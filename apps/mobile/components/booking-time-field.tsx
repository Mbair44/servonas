import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { parseBookingTime, serializeBookingTime, type BookingTimeSelection } from "../lib/bookingTimeSelection";
import { createThemedStyles } from "./theme-provider";

export function BookingTimeField({ label, value, disabled, onChange }: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<BookingTimeSelection>(() => parseBookingTime(value));
  const display = parseBookingTime(value);
  const result = serializeBookingTime(selection);
  const step = (part: "hour" | "minute", amount: number) => {
    setSelection(current => {
      const number = Number(current[part]) || 0;
      const next = part === "hour"
        ? ((number - 1 + amount + 12) % 12) + 1
        : (number + amount + 60) % 60;
      return { ...current, [part]: String(next).padStart(part === "minute" ? 2 : 1, "0") };
    });
  };
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Select ${label}`}
        accessibilityState={{ disabled }} disabled={disabled}
        style={[styles.input, disabled && styles.disabled]}
        onPress={() => { setSelection(parseBookingTime(value)); setOpen(true); }}>
        <Text style={styles.text}>{value ? `${display.hour}:${display.minute} ${display.period}` : "Select"}</Text>
      </Pressable>
      <Modal transparent animationType="slide" visible={open} onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <View style={styles.card}>
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" onPress={() => setOpen(false)}><Text style={styles.action}>Cancel</Text></Pressable>
              <Pressable accessibilityRole="button" disabled={!result} onPress={() => {
                if (!result) return;
                setOpen(false);
                onChange(result);
              }}><Text style={[styles.action, !result && styles.disabled]}>Done</Text></Pressable>
            </View>
            <Text style={styles.label}>{label}</Text>
            <View style={styles.controls}>
              {(["hour", "minute"] as const).map(part => (
                <View key={part} style={styles.column}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Increase ${part}`} onPress={() => step(part, 1)} style={styles.button}><Text style={styles.text}>+</Text></Pressable>
                  <TextInput accessibilityLabel={part} keyboardType="number-pad" maxLength={2}
                    value={selection[part]} onChangeText={text => setSelection(current => ({ ...current, [part]: text.replace(/\D/g, "") }))}
                    style={styles.number} />
                  <Pressable accessibilityRole="button" accessibilityLabel={`Decrease ${part}`} onPress={() => step(part, -1)} style={styles.button}><Text style={styles.text}>−</Text></Pressable>
                  <Text style={styles.text}>{part === "hour" ? "Hour" : "Minute"}</Text>
                </View>
              ))}
              <View style={styles.column}>
                {(["AM", "PM"] as const).map(period => (
                  <Pressable key={period} accessibilityRole="button" accessibilityState={{ selected: selection.period === period }}
                    onPress={() => setSelection(current => ({ ...current, period }))}
                    style={[styles.button, selection.period === period && styles.selected]}>
                    <Text style={styles.text}>{period}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            {!result ? <Text style={styles.text}>Enter an hour from 1 to 12 and minutes from 0 to 59.</Text> : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const useStyles = createThemedStyles(colors => StyleSheet.create({
  field: { gap: 5 },
  label: { fontSize: 14, fontWeight: "800", color: colors.navy },
  input: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 12, minHeight: 48, paddingHorizontal: 13, justifyContent: "center" },
  text: { fontSize: 16, color: colors.navy },
  disabled: { opacity: 0.5 },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "#00000066" },
  card: { backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32, gap: 16 },
  actions: { flexDirection: "row", justifyContent: "space-between" },
  action: { color: colors.blue, fontSize: 16, fontWeight: "800" },
  controls: { flexDirection: "row", justifyContent: "space-around", alignItems: "center" },
  column: { alignItems: "center", gap: 8 },
  button: { minWidth: 52, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: colors.softBlue },
  selected: { borderWidth: 2, borderColor: colors.blue },
  number: { width: 64, height: 48, textAlign: "center", fontSize: 22, color: colors.navy, borderWidth: 1, borderColor: colors.border, borderRadius: 10 },
}));
