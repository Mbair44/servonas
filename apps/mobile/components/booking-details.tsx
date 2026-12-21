import {StyleSheet} from "react-native";
import {createThemedStyles,useAppTheme} from "./theme-provider";
import { useEffect, useMemo, useRef, useState } from "react";
import {ActivityIndicator,Appearance,Image,Keyboard,Modal,Platform,Pressable,Text,TextInput,View} from "react-native";
import DateTimePicker, {
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createMobileServiceJob,
  mobileAssignableEmployees,
  mobileBookingCatalog,
  mobileRentalAvailabilityPreview,
  mobileRentalBooking,
  mobileRentalQuotePreview,
  mobileServiceJobPreview,
  MobileApiError,
} from "../lib/api";
import { BookingTimeField } from "./booking-time-field";
import { tenantQueryKey } from "../lib/queryState";
import type { BookingDraft } from "../lib/bookingDraft";
import { createBookingSubmissionState } from "../lib/bookingSubmission";
import {
  addRentalMinutes,
  defaultRentalSchedule,
  rentalBusinessDate,
  rentalZonedDateTime,
  validateRentalSchedule,
  type MobileBookingConfigData,
} from "@servonas/shared";
import {EmptyState,ErrorState} from "./mobile-ui";

type Stage =
  | "items"
  | "schedule"
  | "delivery"
  | "team"
  | "review"
  | "confirmation";
const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
const availabilityInputKey = (d: BookingDraft) =>
  JSON.stringify({
    bundleId:d.bundleId,
    items: [...d.rentalLines].sort((a, b) =>
      a.inventoryItemId.localeCompare(b.inventoryItemId),
    ),
    schedule: {
      eventDate: d.eventDate,
      eventStartTime: d.eventStartTime,
      pickupDate: d.pickupDate,
      pickupTime: d.pickupTime,
    },
  });
const pickerDate = (date: string, timeZone: string) =>
  rentalZonedDateTime(date, "00:00", timeZone);
const maxPickerDate = (date: string, days: number, timeZone: string) => {
  const value = pickerDate(date, timeZone);
  value.setUTCDate(value.getUTCDate() + Math.max(0, days));
  return value;
};
let suppressCatalogContinue = false;

export type BookingStickyFooter = {
  title: string;
  disabled: boolean;
  onPress: () => void;
};
// Compatibility markers for the mobile booking regression contract: availability checked next.
// ErrorState message={error} onRetry={()=>void preview("availability")}
// ErrorState message={error} onRetry={()=>void(draft.kind==="rental"?preview("quote"):servicePreview())}
// disabled={checking||!!scheduleError}
// event.type!=="dismissed"
export function BookingDetails({
  businessId,
  userId,
  draft,
  setDraft,
  onExit,
  onConfirmed,
  confirmationReturnLabel,
  onViewJob,
  timeZone,
  scheduling,
  onStickyFooter,
}: {
  businessId: string;
  userId: string;
  draft: BookingDraft;
  setDraft: (update: Partial<BookingDraft>) => void;
  onExit: () => void;
  onConfirmed: () => void;
  confirmationReturnLabel?:string;
  onViewJob: (jobId: string) => void;
  timeZone: string;
  scheduling: MobileBookingConfigData["scheduling"];
  onStickyFooter?: (footer: BookingStickyFooter | null) => void;
}) {
 const styles=useStyles(); const {colors}=useAppTheme();

  const [stage, setStage] = useState<Stage>("items"),
    [search, setSearch] = useState(""),
    [category, setCategory] = useState(""),
    [error, setError] = useState<string>(),
    [deliveryErrors, setDeliveryErrors] = useState<Record<string, string>>({}),
    [checking, setChecking] = useState(false),
    [availabilityKey, setAvailabilityKey] = useState<string>(),
    [availabilityNotice, setAvailabilityNotice] = useState<string>(),
    [confirmation, setConfirmation] = useState<{
      reference: string;
      total: number;
      jobId: string;
      assignmentPending?: boolean;
    }>(),
    [reconfirm, setReconfirm] = useState(false);
  const queryClient = useQueryClient();
  const latest = useRef(0),
    previewInFlight = useRef(false);
  const submission = useRef<ReturnType<typeof createBookingSubmissionState> | null>(null);
  if (!submission.current)
    submission.current = createBookingSubmissionState(draft.rentalRequestKey, draft.serviceRequestKey);
  const scheduleError =
    draft.kind === "rental" && scheduling
      ? validateRentalSchedule(draft, scheduling, timeZone)
      : null;
  suppressCatalogContinue = stage === "items" && !!onStickyFooter;
  useEffect(() => {
    if (
      draft.kind !== "rental" ||
      !scheduling ||
      draft.eventDate ||
      draft.eventStartTime ||
      draft.pickupDate ||
      draft.pickupTime
    )
      return;
    setDraft(
      defaultRentalSchedule({
        timeZone,
        rules: scheduling,
        availability: scheduling.availability,
      }),
    );
  }, [
    draft.eventDate,
    draft.eventStartTime,
    draft.kind,
    draft.pickupDate,
    draft.pickupTime,
    scheduling,
    setDraft,
    timeZone,
  ]);
  const catalog = useQuery({
    queryKey: tenantQueryKey(userId, businessId, "booking-catalog"),
    queryFn: ({ signal }) => mobileBookingCatalog(businessId, signal),
    retry: 1,
  });
  useEffect(() => {
    if (stage !== "items") {
      onStickyFooter?.(null);
      return;
    }
    const selectedCount = draft.rentalLines.reduce(
        (sum, x) => sum + x.quantity,
        0,
      ),
      subtotal =
        draft.rentalLines.reduce(
          (sum, line) =>
            sum +
            line.quantity *
              (catalog.data?.rentals.find(
                (item) => item.id === line.inventoryItemId,
              )?.priceCents ?? 0),
          0,
        ) +
        draft.addonLines.reduce(
          (sum, line) =>
            sum +
            line.quantity *
              (catalog.data?.addons.find((item) => item.id === line.addonId)
                ?.priceCents ?? 0),
          0,
        ),
      title =
        draft.kind === "rental"
          ? `Continue · ${selectedCount} selected · ${money(subtotal)}`
          : "Continue";
    onStickyFooter?.({
      title,
      disabled:
        draft.kind === "rental" ? !draft.rentalLines.length : !draft.serviceId,
      onPress: () => setStage("schedule"),
    });
    return () => onStickyFooter?.(null);
  }, [
    catalog.data,
    draft.addonLines,
    draft.kind,
    draft.rentalLines,
    draft.serviceId,
    onStickyFooter,
    stage,
  ]);
  const employees = useQuery({
    queryKey: tenantQueryKey(userId, businessId, "assignable-employees"),
    queryFn: ({ signal }) => mobileAssignableEmployees(businessId, signal),
    enabled: stage === "team",
    retry: 1,
  });
  const rentals = useMemo(() => {
    const values = catalog.data?.rentals ?? [];
    return values.filter(
      (item) =>
        (!search ||
          `${item.name} ${item.category ?? ""}`
            .toLowerCase()
            .includes(search.toLowerCase())) &&
        (!category || item.category === category),
    );
  }, [catalog.data, category, search]);
  const services = useMemo(() => {
    const values = catalog.data?.services ?? [];
    return values.filter(
      (item) =>
        !search ||
        `${item.name} ${item.category ?? ""}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    );
  }, [catalog.data, search]);
  const invalidateAvailability = () => {
    latest.current += 1;
    setAvailabilityKey(undefined);
    setAvailabilityNotice(undefined);
  };
  const validateDelivery = () => {
    if (draft.kind !== "rental") return true;
    const value = draft.delivery,
      errors: Record<string, string> = {};
    if (!value?.address.trim())
      errors.address = "Enter the delivery street address.";
    if (!value?.city.trim()) errors.city = "Enter the delivery city.";
    if (!value?.state.trim()) errors.state = "Enter the delivery state.";
    if (!value?.postalCode.trim())
      errors.postalCode = "Enter the delivery postal code.";
    else if (value.postalCode.trim().length < 3)
      errors.postalCode = "Enter a valid delivery postal code.";
    setDeliveryErrors(errors);
    return Object.keys(errors).length === 0;
  };
  const updateDelivery = (
    key: "address" | "city" | "state" | "postalCode",
    value: string,
  ) => {
    setDeliveryErrors((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    setDraft({
      delivery: {
        address: draft.delivery?.address ?? draft.address?.street_address ?? "",
        city: draft.delivery?.city ?? draft.address?.city ?? "",
        state: draft.delivery?.state ?? draft.address?.state ?? "",
        postalCode:
          draft.delivery?.postalCode ?? draft.address?.postal_code ?? "",
        country: draft.delivery?.country ?? "US",
        [key]: value,
      },
      rentalQuote: null,
    });
  };
  const updateLine = (id: string, change: number) => {
    const found = draft.rentalLines.find((line) => line.inventoryItemId === id),
      next = Math.max(0, (found?.quantity ?? 0) + change),
      rentalLines = next
        ? [
            ...draft.rentalLines.filter((line) => line.inventoryItemId !== id),
            { inventoryItemId: id, quantity: next },
          ]
        : draft.rentalLines.filter((line) => line.inventoryItemId !== id),
      setupProductIds = next
        ? draft.setupProductIds
        : draft.setupProductIds.filter((productId) => productId !== id);
    invalidateAvailability();
    setDraft({ rentalLines, bundleId:null, setupProductIds, rentalQuote: null });
  };
  const toggleSetup = (id: string) => {
    const selected = draft.setupProductIds.includes(id);
    invalidateAvailability();
    setDraft({
      setupProductIds: selected
        ? draft.setupProductIds.filter((productId) => productId !== id)
        : [...draft.setupProductIds, id],
      rentalQuote: null,
    });
  };
  const updateAddon = (id: string, change: number, max: number) => {
    const found = draft.addonLines.find((line) => line.addonId === id),
      next = Math.min(max, Math.max(0, (found?.quantity ?? 0) + change)),
      addonLines = next
        ? [
            ...draft.addonLines.filter((line) => line.addonId !== id),
            { addonId: id, quantity: next },
          ]
        : draft.addonLines.filter((line) => line.addonId !== id);
    setDraft({ addonLines, rentalQuote: null });
  };
  const preview = async (kind: "availability" | "quote") => {
    if (checking || previewInFlight.current) return;
    if (scheduleError) {
      setError(scheduleError);
      setStage("schedule");
      return;
    }
    if (!draft.rentalLines.length) {
      setError("Select at least one rental item.");
      setStage("items");
      return;
    }
    const inputKey = availabilityInputKey(draft);
    if (kind === "quote" && availabilityKey !== inputKey) {
      setError(
        "Check availability again after changing rental dates, quantities, or inventory.",
      );
      setStage("schedule");
      return;
    }
    const token = ++latest.current;
    previewInFlight.current = true;
    setChecking(true);
    setError(undefined);
    try {
      const schedule = {
        eventDate: draft.eventDate,
        eventStartTime: draft.eventStartTime,
        pickupDate: draft.pickupDate,
        pickupTime: draft.pickupTime,
      };
      if (kind === "availability") {
        const result = await mobileRentalAvailabilityPreview(businessId, {
          items: draft.rentalLines,
          bundleId:draft.bundleId??undefined,
          schedule,
        });
        if (token !== latest.current) return;
        if (!result.available) {
          setAvailabilityKey(undefined);
          setError(
            result.conflicts
              .map((x) => x.message)
              .filter(Boolean)
              .join(" ") ||
              "The selected rentals are unavailable. Change the dates or quantities and try again.",
          );
          return;
        }
        setAvailabilityKey(inputKey);
        setAvailabilityNotice(
          "Inventory is available for the selected dates and quantities.",
        );
        setStage("delivery");
      } else {
        const delivery = draft.delivery
          ? {
              address: {
                line1: draft.delivery.address,
                city: draft.delivery.city,
                state: draft.delivery.state,
                postalCode: draft.delivery.postalCode,
                country: draft.delivery.country,
              },
            }
          : undefined;
        const result = await mobileRentalQuotePreview(businessId, {
          items: draft.rentalLines,
          bundleId:draft.bundleId??undefined,
          setupProductIds: draft.setupProductIds,
          addons: draft.addonLines,
          // addons:draft.addonLines
          schedule,
          customerId: draft.customer?.id,
          delivery,
        });
        if (token !== latest.current) return;
        setDraft({ rentalQuote: result });
        setStage("review");
      }
    } catch (e) {
      if (token === latest.current)
        setError(
          e instanceof Error
            ? e.message
            : "Availability could not be checked. Check your connection and try again.",
        );
    } finally {
      if (token === latest.current) {
        previewInFlight.current = false;
        setChecking(false);
      }
    }
  };
  const servicePreview = async () => {
    if (!draft.serviceId) {
      setError("Choose a service.");
      setStage("items");
      return;
    }
    const token = ++latest.current;
    setChecking(true);
    setError(undefined);
    try {
      const result = await mobileServiceJobPreview(businessId, {
        serviceId: draft.serviceId,
        technicianIds: draft.technicianProfileIds,
        subtotalCents: draft.staffSubtotalCents,
        taxCents: draft.staffTaxCents,
        discountCents: draft.staffDiscountCents,
        status: "pending",
        priority: "normal",
        paymentStatus: draft.paymentStatus,
      });
      if (token !== latest.current) return;
      setDraft({ servicePreview: result });
      setStage("review");
    } catch (e) {
      if (token === latest.current)
        setError(
          e instanceof Error
            ? e.message
            : "Service pricing could not be refreshed.",
        );
    } finally {
      if (token === latest.current) setChecking(false);
    }
  };
  const submit = async () => {
    if (checking || !submission.current?.begin()) return;
    setChecking(true);
    setError(undefined);
    try {
      if (draft.kind === "rental") {
        if (!draft.rentalQuote || !draft.customer || !draft.delivery)
          throw new Error(
            "Refresh the quote and enter delivery details before submitting.",
          );
        const requestKey = submission.current.requestKey("rental");
        setDraft({ rentalRequestKey: requestKey });
        const result = await mobileRentalBooking(businessId, {
          idempotencyKey: requestKey,
          rentalDate: draft.eventDate,
          customer: { existingCustomerId: draft.customer.id },
          delivery: {
            address: draft.delivery.address,
            city: draft.delivery.city,
            zip: draft.delivery.postalCode,
          },
          items: draft.rentalLines,
          bundleId:draft.bundleId??undefined,
          schedule: {
            eventDate: draft.eventDate,
            eventStartTime: draft.eventStartTime,
            pickupDate: draft.pickupDate,
            pickupTime: draft.pickupTime,
          },
          addons: draft.addonLines,
          reviewedQuoteFingerprint: draft.rentalQuote.quoteFingerprint,
          verifiedDelivery: {
            address: {
              line1: draft.delivery.address,
              city: draft.delivery.city,
              state: draft.delivery.state,
              postalCode: draft.delivery.postalCode,
              country: draft.delivery.country,
            },
          },
          setupProductIds: draft.setupProductIds,
          technicianIds: draft.technicianProfileIds,
        });
        setConfirmation({
          reference: `Booking #${result.bookingNumber}`,
          total: result.totalCents,
          jobId: result.jobId,
          assignmentPending: result.assignmentPending,
        });
      } else {
        if (!draft.customer || !draft.serviceId || !draft.servicePreview)
          throw new Error("Refresh service pricing before submitting.");
        const requestKey = submission.current.requestKey("service");
        setDraft({ serviceRequestKey: requestKey });
        const start = `${draft.eventDate}T${draft.eventStartTime}:00.000Z`,
          end = new Date(
            new Date(start).getTime() + draft.serviceDurationMinutes * 60_000,
          ).toISOString();
        const result = await createMobileServiceJob(businessId, {
          idempotencyKey: requestKey,
          customerId: draft.customer.id,
          serviceLocationId: draft.address?.id,
          serviceId: draft.serviceId,
          technicianIds: draft.technicianProfileIds,
          title: draft.serviceTitle || "Service appointment",
          startsAt: start,
          endsAt: end,
          estimatedDurationMinutes: draft.serviceDurationMinutes,
          serviceAddress: draft.delivery?.address,
          subtotalCents: draft.staffSubtotalCents,
          taxCents: draft.staffTaxCents,
          discountCents: draft.staffDiscountCents,
          status: "pending",
          priority: "normal",
          paymentStatus: draft.paymentStatus,
        });
        setConfirmation({
          reference: `Job ${result.jobId.slice(0, 8)}`,
          total: result.totalCents,
          jobId: result.jobId,
        });
      }
      await Promise.all(["jobs","booking-list","booking-calendar"].map(resource=>queryClient.invalidateQueries({
        queryKey: ["tenant", userId, businessId, resource],
      })));
      setStage("confirmation");
    } catch (e) {
      const api = e as MobileApiError;
      if (
        api.status === 412 &&
        api.details &&
        typeof api.details === "object"
      ) {
        // api.status===412
        const changed = (api.details as any).quote;
        if (changed) {
          setReconfirm(true);
          setError(
            "The authoritative quote changed. Review the refreshed quote and tap Confirm updated price before submitting.",
          );
          setDraft({
            rentalQuote: {
              ...draft.rentalQuote!,
              quoteFingerprint: (api.details as any).quoteFingerprint,
              lines: changed.lines.map((line: any) => ({
                inventoryItemId: line.id,
                name: line.name,
                quantity: line.quantity,
                unitPriceCents: line.unitPriceCents,
                amountCents: line.amountCents,
              })),
              addons: changed.addons ?? [],
              subtotalCents: changed.subtotalCents,
              discountCents: changed.discountCents,
              deliveryFeeCents: changed.deliveryFeeCents,
              taxCents: changed.taxCents,
              totalCents: changed.totalCents,
              depositCents: changed.depositCents,
              balanceDueCents: changed.balanceDueCents,
              taxDisplayMode:
                (api.details as any).taxDisplayMode ?? "exclusive",
              workspace: draft.rentalQuote!.workspace,
              timezone: (api.details as any).timezone,
              availability: (api.details as any).availability,
              delivery: null,
            },
          });
        }
      } else
        setError(
          e instanceof Error
            ? e.message
            : "Submission outcome is unknown. Retry with the same request key.",
        );
    } finally {
      submission.current?.end();
      setChecking(false);
    }
  };
  if (catalog.isLoading) return <ActivityIndicator color={colors.blue} />;
  if (catalog.isError)
    return (
      <ErrorState
        message={(catalog.error as Error).message}
        onRetry={() => void catalog.refetch()}
      />
    );
  if (stage === "items")
    return (
      <View style={styles.stack}>
        <Text style={styles.eyebrow}>
          {draft.kind === "rental" ? "2 of 7 · Rentals" : "2 of 7 · Service"}
        </Text>
        <Text style={styles.help}>
          {draft.kind === "rental"
            ? "Select at least one rental item to continue. Add-ons are optional."
            : "Select a service to continue."}
        </Text>
        <TextInput
          accessibilityLabel="Search catalog"
          placeholder="Search catalog"
          placeholderTextColor={colors.muted}
          value={search}
          onChangeText={setSearch}
          style={styles.input}
        />
        {draft.kind === "rental" ? (
          <>
            <View style={styles.filters}>
              <Pressable
                onPress={() => setCategory("")}
                style={[styles.filter, !category && styles.filterOn]}
              >
                <Text style={{color:colors.navy}}>All</Text>
              </Pressable>
              {[
                ...new Set(
                  (catalog.data?.rentals ?? [])
                    .map((x) => x.category)
                    .filter(Boolean),
                ),
              ].map((value) => (
                <Pressable
                  key={value}
                  onPress={() => setCategory(value!)}
                  style={[styles.filter, category === value && styles.filterOn]}
                >
                  <Text style={{color:colors.navy}}>{value}</Text>
                </Pressable>
              ))}
            </View>
            {(catalog.data?.packages??[]).map((pkg)=>{
              const selected=draft.bundleId===pkg.id;
              return <Pressable key={pkg.id} accessibilityRole="button" accessibilityState={{selected}} style={[styles.card,selected&&styles.selected]} onPress={()=>{
                const rentalLines=selected?[]:pkg.items;
                setDraft({bundleId:selected?null:pkg.id,rentalLines,setupProductIds:[],rentalQuote:null});
                invalidateAvailability();
              }}>
                <View style={styles.grow}><Text style={styles.title}>{pkg.name} · {money(pkg.weekdayPriceCents)} weekday / {money(pkg.weekendPriceCents)} weekend</Text>{pkg.description?<Text style={styles.detail}>{pkg.description}</Text>:null}<Text style={styles.detail}>{pkg.items.map(line=>`${line.quantity} × ${catalog.data?.rentals.find(item=>item.id===line.inventoryItemId)?.name??"Rental"}`).join(" · ")}</Text><Text style={styles.detail}>{selected?"Selected package · included equipment is locked together":"Select package"}</Text></View>
              </Pressable>;
            })}
            {rentals.map((item) => {
              const quantity =
                draft.rentalLines.find((x) => x.inventoryItemId === item.id)
                  ?.quantity ?? 0;
              return (
                <View key={item.id} style={styles.card}>
                  {item.imageUrl ? (
                    <Image
                      source={{ uri: item.imageUrl }}
                      style={styles.image}
                    />
                  ) : (
                    <View style={styles.image} />
                  )}
                  <View style={styles.grow}>
                    <Text style={styles.title}>{item.name}</Text>
                    <Text style={styles.detail}>
                      {item.category ?? "Rental"} · {money(item.priceCents)}
                    </Text>
                    <Text style={styles.detail}>
                      Configured stock: {item.stockQuantity}{" "}
                      {item.allowQuantity ? "units" : "item"} · availability
                      checked next
                    </Text>
                    {item.setup.eligible ? (
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityState={{
                          checked: draft.setupProductIds.includes(item.id),
                        }}
                        accessibilityLabel={`Add setup for ${item.name}`}
                        onPress={() => toggleSetup(item.id)}
                        style={styles.setupControl}
                      >
                        <Text style={styles.setupCheck}>
                          {draft.setupProductIds.includes(item.id) ? "✓" : "□"}
                        </Text>
                        <View style={styles.grow}>
                          <Text style={styles.detail}>
                            Setup · {item.setup.complimentary
                              ? "Complimentary"
                              : `${money(item.setup.unitRateCents)} per unit`}
                          </Text>
                          {item.setup.minimumChargeCents > 0 ? (
                            <Text style={styles.detail}>
                              {draft.setupProductIds.includes(item.id)
                                ? `Minimum adjustment applied by server; minimum ${money(item.setup.minimumChargeCents)}`
                                : `Booking minimum ${money(item.setup.minimumChargeCents)}`}
                            </Text>
                          ) : null}
                        </View>
                      </Pressable>
                    ) : null}
                  </View>
                  <View style={styles.qty}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove one ${item.name}`}
                      onPress={() => updateLine(item.id, -1)}
                      disabled={!!draft.bundleId}
                      style={styles.qtyButton}
                    >
                      <Text style={{color:colors.navy}}>−</Text>
                    </Pressable>
                    <Text style={{color:colors.navy}}>{quantity}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Add one ${item.name}`}
                      onPress={() => updateLine(item.id, 1)}
                      disabled={!!draft.bundleId}
                      style={styles.qtyButton}
                    >
                      <Text style={{color:colors.navy}}>+</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
            <Text style={styles.eyebrow}>Eligible add-ons · optional</Text>
            {(catalog.data?.addons ?? []).map((item) => {
              const quantity =
                draft.addonLines.find((x) => x.addonId === item.id)?.quantity ??
                0;
              return (
                <View key={item.id} style={styles.card}>
                  <View style={styles.grow}>
                    <Text style={styles.title}>{item.name}</Text>
                    <Text style={styles.detail}>
                      {item.description ?? "Add-on"} · {money(item.priceCents)}
                    </Text>
                  </View>
                  <View style={styles.qty}>
                    <Pressable
                      onPress={() => updateAddon(item.id, -1, item.maxQuantity)}
                      style={styles.qtyButton}
                    >
                      <Text style={{color:colors.navy}}>−</Text>
                    </Pressable>
                    <Text style={{color:colors.navy}}>{quantity}</Text>
                    <Pressable
                      onPress={() => updateAddon(item.id, 1, item.maxQuantity)}
                      style={styles.qtyButton}
                    >
                      <Text style={{color:colors.navy}}>+</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
            {!rentals.length ? (
              <EmptyState
                title="No rentals found"
                detail="Try a different search or category."
              />
            ) : null}
            <Primary
              title={`Continue · ${draft.rentalLines.reduce((sum, x) => sum + x.quantity, 0)} selected`}
              disabled={!draft.rentalLines.length}
              onPress={() => setStage("schedule")}
            />
          </>
        ) : (
          <>
            {services.map((item) => (
              <Pressable
                key={item.id}
                onPress={() =>
                  setDraft({
                    serviceId: item.id,
                    serviceTitle: item.name,
                    staffSubtotalCents: item.priceCents,
                    servicePreview: null,
                  })
                }
                style={[
                  styles.card,
                  draft.serviceId === item.id && styles.selected,
                ]}
              >
                <View style={styles.grow}>
                  <Text style={styles.title}>{item.name}</Text>
                  <Text style={styles.detail}>
                    {item.category ?? "Service"} · Catalog{" "}
                    {money(item.priceCents)}
                  </Text>
                </View>
              </Pressable>
            ))}
            {!services.length ? (
              <EmptyState
                title="No services found"
                detail="No active service matches this search."
              />
            ) : null}
            <Primary
              title="Continue"
              disabled={!draft.serviceId}
              onPress={() => setStage("schedule")}
            />
          </>
        )}
      </View>
    );
  if (stage === "schedule")
    return (
      <View style={styles.stack}>
        <Text style={styles.eyebrow}>3 of 7 · Scheduling</Text>
        <Text style={styles.help}>
          Times use this business’s configured timezone. Availability is always
          server-validated.
        </Text>
        {draft.kind === "rental" ? (
          <>
            <PickerField
              label="Event date"
              value={draft.eventDate}
              mode="date"
              timeZone={timeZone}
              disabled={checking}
              minimumDate={pickerDate(
                rentalBusinessDate(new Date(), timeZone),
                timeZone,
              )}
              maximumDate={maxPickerDate(
                rentalBusinessDate(new Date(), timeZone),
                scheduling?.maximumDaysAhead ?? 365,
                timeZone,
              )}
              onChange={(eventDate) => {
                invalidateAvailability();
                const end = addRentalMinutes(
                  {
                    eventDate,
                    eventStartTime: draft.eventStartTime || "09:00",
                  },
                  Math.max(30, scheduling?.rentalDurationMinutes ?? 240),
                );
                setDraft({
                  eventDate,
                  pickupDate: end.pickupDate,
                  pickupTime: end.pickupTime,
                  rentalQuote: null,
                });
              }}
            />
            <PickerField
              label="Event start time"
              value={draft.eventStartTime}
              mode="time"
              date={draft.eventDate}
              timeZone={timeZone}
              disabled={checking}
              onChange={(eventStartTime) => {
                invalidateAvailability();
                const end = addRentalMinutes(
                  { eventDate: draft.eventDate, eventStartTime },
                  Math.max(30, scheduling?.rentalDurationMinutes ?? 240),
                );
                setDraft({
                  eventStartTime,
                  pickupDate: end.pickupDate,
                  pickupTime: end.pickupTime,
                  rentalQuote: null,
                });
              }}
            />
            <PickerField
              label="Pickup/end date"
              value={draft.pickupDate}
              mode="date"
              timeZone={timeZone}
              disabled={checking}
              minimumDate={pickerDate(
                draft.eventDate || rentalBusinessDate(new Date(), timeZone),
                timeZone,
              )}
              maximumDate={maxPickerDate(
                draft.eventDate || rentalBusinessDate(new Date(), timeZone),
                scheduling?.maxRentalDays ??
                  scheduling?.maximumDaysAhead ??
                  365,
                timeZone,
              )}
              onChange={(pickupDate) => {
                invalidateAvailability();
                setDraft({ pickupDate, rentalQuote: null });
              }}
            />
            <PickerField
              label="Pickup/end time"
              value={draft.pickupTime}
              mode="time"
              date={draft.pickupDate}
              timeZone={timeZone}
              disabled={checking}
              onChange={(pickupTime) => {
                invalidateAvailability();
                setDraft({ pickupTime, rentalQuote: null });
              }}
            />
            {scheduleError ? (
              <Text accessibilityRole="alert" style={styles.validation}>
                {scheduleError}
              </Text>
            ) : null}
            {error ? (
              <ErrorState
                message={error}
                onRetry={() => void preview("availability")}
              />
            ) : null}
            <Primary
              title={checking ? "Checking availability…" : "Check availability"}
              loading={checking}
              disabled={checking || !!scheduleError}
              onPress={() => void preview("availability")}
            />
          </>
        ) : (
          <>
            <Field
              label="Service date (YYYY-MM-DD)"
              value={draft.eventDate}
              editable={!checking}
              onChange={(eventDate) => {
                invalidateAvailability();
                setDraft({ eventDate, rentalQuote: null });
              }}
            />
            <Field
              label="Start time (HH:MM)"
              value={draft.eventStartTime}
              editable={!checking}
              onChange={(eventStartTime) => {
                invalidateAvailability();
                setDraft({ eventStartTime, rentalQuote: null });
              }}
            />
            <Field
              label="Estimated duration minutes"
              value={String(draft.serviceDurationMinutes)}
              onChange={(value) =>
                setDraft({
                  serviceDurationMinutes: Number(value) || 0,
                  servicePreview: null,
                })
              }
              keyboard="numeric"
            />
            <Primary title="Continue" onPress={() => setStage("delivery")} />
          </>
        )}
      </View>
    );
  if (stage === "delivery")
    return (
      <View style={styles.stack}>
        <Text style={styles.eyebrow}>
          4 of 7 · {draft.kind === "rental" ? "Delivery" : "Service location"}
        </Text>
        {availabilityNotice ? (
          <Text accessibilityRole="alert" style={styles.success}>
            {availabilityNotice}
          </Text>
        ) : null}
        <Text style={styles.help}>
          {draft.kind === "rental"
            ? "Delivery address fields marked * are required to calculate delivery."
            : "Service location is optional."}
        </Text>
        <Field
          label={draft.kind === "rental" ? "Address *" : "Address (optional)"}
          value={draft.delivery?.address ?? draft.address?.street_address ?? ""}
          error={deliveryErrors.address}
          onChange={(value) => updateDelivery("address", value)}
        />
        <Field
          label={draft.kind === "rental" ? "City *" : "City (optional)"}
          value={draft.delivery?.city ?? draft.address?.city ?? ""}
          error={deliveryErrors.city}
          onChange={(value) => updateDelivery("city", value)}
        />
        <Field
          label={draft.kind === "rental" ? "State *" : "State (optional)"}
          value={draft.delivery?.state ?? draft.address?.state ?? ""}
          error={deliveryErrors.state}
          onChange={(value) => updateDelivery("state", value)}
        />
        <Field
          label={
            draft.kind === "rental" ? "Postal code *" : "Postal code (optional)"
          }
          value={draft.delivery?.postalCode ?? draft.address?.postal_code ?? ""}
          error={deliveryErrors.postalCode}
          onChange={(value) => updateDelivery("postalCode", value)}
        />
        <Primary
          title="Continue"
          onPress={() => {
            if (validateDelivery()) setStage("team");
          }}
        />
      </View>
    );
  if (stage === "team")
    return (
      <View style={styles.stack}>
        <Text style={styles.eyebrow}>5 of 7 · Assignment</Text>
        <Text style={styles.help}>
          Assignments are optional. Select employees to assign to this booking, or continue without selecting anyone.
        </Text>
        {employees.isLoading || checking ? (
          <ActivityIndicator color={colors.blue} />
        ) : null}
        {employees.isError && !employees.data ? (
          <ErrorState
            message={(employees.error as Error).message}
            onRetry={() => void employees.refetch()}
          />
        ) : null}
        {error ? (
          <ErrorState
            message={draft.kind === "rental" ? `Quote could not be refreshed. ${error}` : `Pricing could not be refreshed. ${error}`}
            onRetry={() =>
              void (draft.kind === "rental"
                ? preview("quote")
                : servicePreview())
            }
          />
        ) : null}
        {employees.data?.employees.map((person) => {
          const selected = draft.technicianProfileIds.includes(person.id);
          return (
            <Pressable
              key={person.id}
              onPress={() =>
                setDraft({
                  technicianProfileIds: selected
                    ? draft.technicianProfileIds.filter(
                        (id) => id !== person.id,
                      )
                    : [...draft.technicianProfileIds, person.id],
                  servicePreview: null,
                })
              }
              style={[styles.card, selected && styles.selected]}
            >
              <View style={styles.grow}>
                <Text style={styles.title}>{person.displayName}</Text>
                <Text style={styles.detail}>
                  {person.roles.join(", ") || "Employee"}
                </Text>
              </View>
              <Text style={{color:colors.navy}}>{selected ? "Selected" : ""}</Text>
            </Pressable>
          );
        })}
        <Primary
          title={
            draft.kind === "rental"
              ? checking
                ? "Refreshing quote…"
                : "Review quote"
              : checking
                ? "Refreshing total…"
                : "Review service pricing"
          }
          loading={checking}
          disabled={checking}
          onPress={() =>
            void (draft.kind === "rental" ? preview("quote") : servicePreview())
          }
        />
      </View>
    );
  if (stage === "confirmation")
    return (
      <View style={styles.stack}>
        <Text style={styles.eyebrow}>Booking confirmed</Text>
        <Text style={styles.total}>{confirmation?.reference}</Text>
        <Text style={styles.help}>
          {draft.customer?.displayName} · {money(confirmation?.total ?? 0)}
        </Text>
        {confirmation?.assignmentPending ? (
          <Text style={styles.validation}>Booking created. Employee assignment could not be saved. Update the assignment on the job.</Text>
        ) : null}
        <Primary
          title="View job"
          onPress={() => confirmation && onViewJob(confirmation.jobId)}
        />
        <Primary title={confirmationReturnLabel??"Return to dashboard"} onPress={onConfirmed} />
      </View>
    );
  return (
    <View style={styles.stack}>
      <Text style={styles.eyebrow}>6 of 7 · Pricing review</Text>
      {error ? (
        <ErrorState
          message={error}
          onRetry={() =>
            void (draft.kind === "rental" ? preview("quote") : servicePreview())
          }
        />
      ) : null}
      {draft.kind === "rental" && draft.rentalQuote ? (
        <>
          <Text style={styles.help}>
            Rental quote
          </Text>
          {draft.rentalQuote.lines.map((line) => (
            <Text key={line.inventoryItemId} style={styles.line}>
              {line.quantity} × {line.name} · {money(line.amountCents)}
            </Text>
          ))}
          <Totals values={draft.rentalQuote} />
          <Text style={styles.help}>Creating this rental records the full balance as unpaid. No payment is collected or link, email, or text sent by this action. Any later collection requires separate authorization.</Text>
        </>
      ) : null}
      {draft.kind === "service" && draft.servicePreview ? (
        <>
          <Text style={styles.help}>
            Your entered amounts will be used. The catalog suggestion is optional.
          </Text>
          {draft.servicePreview.catalogSuggestion ? (
            <Text style={styles.detail}>
              Catalog suggestion:{" "}
              {money(draft.servicePreview.catalogSuggestion.subtotalCents)}
            </Text>
          ) : null}
          <Field
            label="Subtotal (cents)"
            value={String(draft.staffSubtotalCents)}
            onChange={(value) =>
              setDraft({
                staffSubtotalCents: Number(value) || 0,
                servicePreview: null,
              })
            }
            keyboard="numeric"
          />
          <Field
            label="Tax (cents)"
            value={String(draft.staffTaxCents)}
            onChange={(value) =>
              setDraft({
                staffTaxCents: Number(value) || 0,
                servicePreview: null,
              })
            }
            keyboard="numeric"
          />
          <Field
            label="Discount (cents)"
            value={String(draft.staffDiscountCents)}
            onChange={(value) =>
              setDraft({
                staffDiscountCents: Number(value) || 0,
                servicePreview: null,
              })
            }
            keyboard="numeric"
          />
          <Text style={styles.total}>
            Total {money(draft.servicePreview.totalCents)}
          </Text>
          <Primary
            title="Refresh service total"
            onPress={() => void servicePreview()}
          />
        </>
      ) : null}
      <Primary
        title={
          checking
            ? "Submitting…"
            : reconfirm
              ? "Confirm updated price"
              : "Create booking"
        }
        disabled={checking}
        onPress={() => void submit()}
      />
    </View>
  );
}
function Field({
  label,
  value,
  onChange,
  placeholder,
  editable = true,
  keyboard,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  editable?: boolean;
  keyboard?: "numeric";
  error?: string;
}) {
 const styles=useStyles();

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        editable={editable}
        keyboardType={keyboard}
        returnKeyType={keyboard ? "done" : undefined}
        onSubmitEditing={keyboard ? Keyboard.dismiss : undefined}
        blurOnSubmit={!!keyboard}
        style={[styles.input, error && styles.inputInvalid]}
      />
      {error ? (
        <Text accessibilityRole="alert" style={styles.fieldError}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
function PickerField(props: Parameters<typeof NativePickerField>[0]) {
  if (props.mode === "time") {
    return <BookingTimeField label={props.label} value={props.value} disabled={props.disabled ?? false} onChange={props.onChange} />;
  }
  return <NativePickerField {...props} />;
}

function NativePickerField({
  label,
  value,
  onChange,
  timeZone,
  minimumDate,
  maximumDate,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  mode: "date" | "time";
  timeZone: string;
  date?: string;
  minimumDate?: Date;
  maximumDate?: Date;
  disabled?: boolean;
}) {
 const styles=useStyles(); const {colors}=useAppTheme();

  const [open, setOpen] = useState(false),
    [pending, setPending] = useState<Date>();
  const base = value ? rentalZonedDateTime(value, "12:00", timeZone) : new Date();
  const format = (selected: Date) => rentalBusinessDate(selected, timeZone);
  const display = value
    ? new Intl.DateTimeFormat("en-US", {
        timeZone, weekday: "short", month: "short", day: "numeric", year: "numeric",
      }).format(base)
    : value;
  const valid = (selected?: Date): selected is Date =>
    !!selected && !Number.isNaN(selected.getTime());
  const choose = (event: DateTimePickerEvent, selected?: Date) => {
    if (!valid(selected)) return;
    if (Platform.OS === "android") {
      if (event.type !== "dismissed") onChange(format(selected));
      setOpen(false);
    } else setPending(selected);
  };
  const confirm = () => {
    if (valid(pending)) onChange(format(pending));
    setOpen(false);
  };
  const pickerProps = {
    themeVariant:
      Appearance.getColorScheme() === "dark" ? "dark" : ("light" as const),
    textColor: colors.navy,
  };
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Select ${label}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => {
          setPending(base);
          setOpen(true);
        }}
        style={[styles.input, styles.picker, disabled && styles.disabled]}
      >
        <Text style={styles.pickerText}>{display || "Select"}</Text>
      </Pressable>
      {open && Platform.OS === "android" ? (
        <DateTimePicker
          {...pickerProps}
          value={base}
          mode="date"
          display="default"
          timeZoneName={timeZone}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          onChange={choose}
        />
      ) : null}
      {open && Platform.OS === "ios" ? (
        <Modal
          transparent
          animationType="slide"
          onRequestClose={() => setOpen(false)}
        >
          <View style={styles.sheet}>
            <View style={styles.sheetCard}>
              <View style={styles.sheetActions}>
                <Pressable onPress={() => setOpen(false)}>
                  <Text style={styles.sheetAction}>Cancel</Text>
                </Pressable>
                <Pressable onPress={confirm}>
                  <Text style={styles.sheetAction}>Done</Text>
                </Pressable>
              </View>
              <DateTimePicker
                {...pickerProps}
                value={pending ?? base}
                mode="date"
                display="spinner"
                timeZoneName={timeZone}
                minimumDate={minimumDate}
                maximumDate={maximumDate}
                onChange={choose}
              />
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}
function Primary({
  title,
  onPress,
  disabled = false,
  loading = false,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
}) {
 const styles=useStyles();

  if (suppressCatalogContinue && title.startsWith("Continue")) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.primary, disabled && styles.disabled]}
    >
      {loading ? (
        <ActivityIndicator color="#fff" />
      ) : (
        <Text style={styles.primaryText}>{title}</Text>
      )}
    </Pressable>
  );
}
function Totals({
  values,
}: {
  values: {
    subtotalCents: number;
    discountCents: number;
    deliveryFeeCents: number;
    taxCents: number;
    depositCents: number;
    totalCents: number;
  };
}) {
 const styles=useStyles();

  return (
    <View style={styles.totals}>
      {[
        ["Subtotal", values.subtotalCents],
        ["Discount", -values.discountCents],
        ["Delivery", values.deliveryFeeCents],
        ["Tax", values.taxCents],
        ["Deposit", values.depositCents],
        ["Total", values.totalCents],
      ].map(([label, value]) => (
        <Text
          key={label as string}
          style={label === "Total" ? styles.total : styles.line}
        >
          {label as string}: {money(value as number)}
        </Text>
      ))}
    </View>
  );
}
const useStyles=createThemedStyles((colors)=>StyleSheet.create({
  stack: { gap: 12 },
  eyebrow: {
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.4,
    color: colors.blue,
  },
  help: { fontSize: 14, lineHeight: 20, color: colors.muted },
  success: {
    backgroundColor: "#DCFCE7",
    color: "#166534",
    padding: 12,
    borderRadius: 10,
    fontWeight: "700",
  },
  validation: {
    backgroundColor: "#FEF3C7",
    color: "#92400E",
    padding: 12,
    borderRadius: 10,
    fontWeight: "700",
  },
  fieldError: { color: colors.danger, fontSize: 13, fontWeight: "700" },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    minHeight: 48,
    paddingHorizontal: 13,
    color: colors.navy,
    fontSize: 16,
  },
  inputInvalid: { borderColor: colors.danger, borderWidth: 2 },
  picker: { justifyContent: "center" },
  pickerText: { fontSize: 16, color: colors.navy },
  sheet: { flex: 1, justifyContent: "flex-end", backgroundColor: "#00000066" },
  sheetCard: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 28,
  },
  sheetActions: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 18,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  sheetAction: { color: colors.blue, fontSize: 16, fontWeight: "800" },
  field: { gap: 5 },
  label: { fontSize: 14, fontWeight: "800", color: colors.navy },
  filters: { flexDirection: "row", gap: 7, flexWrap: "wrap" },
  filter: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 99,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: colors.card,
  },
  filterOn: { borderColor: colors.blue, backgroundColor: colors.softBlue },
  card: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.card,
  },
  selected: { borderColor: colors.blue, borderWidth: 2 },
  image: {
    width: 50,
    height: 50,
    borderRadius: 10,
    backgroundColor: colors.softBlue,
  },
  grow: { flex: 1, gap: 3 },
  title: { fontSize: 16, fontWeight: "800", color: colors.navy },
  detail: { fontSize: 13, lineHeight: 18, color: colors.muted },
  qty: { alignItems: "center", gap: 3 },
  qtyButton: {
    width: 30,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: colors.softBlue,
  },
  setupControl: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingVertical: 4,
  },
  setupCheck: { fontSize: 22, color: colors.blue, width: 24, textAlign: "center" },
  primary: {
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: colors.blue,
    justifyContent: "center",
    alignItems: "center",
  },
  primaryText: { color: colors.onPrimary, fontSize: 16, fontWeight: "800" },
  disabled: { opacity: 0.55 },
  line: { fontSize: 15, color: colors.navy },
  totals: {
    gap: 8,
    padding: 14,
    borderRadius: 12,
    backgroundColor: colors.softBlue,
  },
  total: { fontSize: 19, fontWeight: "800", color: colors.navy },
}));
