import {StyleSheet} from "react-native";
import {createThemedStyles,useAppTheme} from "../components/theme-provider";
import { useCallback, useEffect, useState } from "react";
import {ActivityIndicator,Button,Image,KeyboardAvoidingView,Linking,Platform,Pressable,SafeAreaView,ScrollView,Text,TextInput,View} from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import {readPendingMessage,clearPendingMessage,messageAccountAllowed} from "../lib/messageNotification";
import {readPendingBooking,clearPendingBooking,pendingAccountAllowed} from "../lib/bookingNotification";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { mobileMe } from "../lib/api";
import { preferences, type Experience } from "../lib/preferences";
import { allowedExperiences, selectedExperience, selectedWorkspace } from "../lib/navigation";
import { clearForAccountChange, clearForExperienceChange, clearForWorkspaceChange, mobileMeQueryKey, refreshAuthorizedWorkspaces } from "../lib/queryState";
import { deactivateIncomingMessageNotifications, enableIncomingMessageNotifications, watchIncomingMessagePushToken } from "../lib/deviceNotifications";
import { clearBookingDraftForWorkspace } from "../lib/bookingDraft";
import {ButtonAction,SectionHeader} from "../components/foundation-ui";
import icon from "../assets/icon.png";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import * as Clipboard from "expo-clipboard";

export default function FoundationScreen() {
 const styles=useStyles();

  const [session, setSession] = useState<any>();
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [savedWorkspace, setSavedWorkspace] = useState<string | null>(null);
  const [savedExperience, setSavedExperience] = useState<string | null>(null);
  const [notificationMessage,setNotificationMessage]=useState<string>();
  const client = useQueryClient();
  const router = useRouter();

  useEffect(() => {
    Promise.all([supabase.auth.getSession(), preferences.workspace(), preferences.experience()]).then(([{ data }, workspace, experience]) => {
      setSession(data.session);
      setSavedWorkspace(workspace);
      setSavedExperience(experience);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      clearForAccountChange(client);
      if (!next) {
        setSavedWorkspace(null);
        setSavedExperience(null);
      }
    });
    return () => data.subscription.unsubscribe();
  }, [client]);

  useFocusEffect(useCallback(()=>{
    let active=true;
    void Promise.all([preferences.workspace(),preferences.experience()]).then(([w,e])=>{
      if(active){setSavedWorkspace(w);setSavedExperience(e);}
    });
    return()=>{active=false;};
  },[]));
  useEffect(()=>{
    if(!ready||!session)return;
    let active=true;
    void (async()=>{
      const pending=await readPendingBooking();
      if(!active)return;
      if(pending){
        if(!pendingAccountAllowed(pending,session.user.id))await clearPendingBooking();
        else {router.replace("/booking-notification" as never);return;}
      }
      const message=await readPendingMessage();
      if(!active||!message)return;
      if(!messageAccountAllowed(message,session.user.id)){await clearPendingMessage();return;}
      router.replace("/message-notification" as never);
    })();
    return()=>{active=false;};
  },[ready,session?.user.id,router]);

  const me = useQuery({
    queryKey: mobileMeQueryKey(session?.user.id),
    queryFn: ({ signal }) => mobileMe(signal),
    enabled: !!session,
    retry: (count, requestError: any) => requestError?.status === 401 ? false : count < 1,
  });
  const workspaces = me.data?.workspaces ?? [];
  const workspace = selectedWorkspace(workspaces, savedWorkspace);
  const experience = workspace ? selectedExperience(workspace, savedExperience) : null;

  // A stored choice is only a preference. Reconcile it against the latest
  // server-authorized workspace list after sign-in or a /me refresh.
  useEffect(() => {
    if (!session || !workspace || me.isLoading || me.isError) return;
    if (savedWorkspace !== workspace.id) {
      setSavedWorkspace(workspace.id);
      void preferences.setWorkspace(workspace.id);
    }
    if (savedExperience !== experience) {
      setSavedExperience(experience);
      void (experience ? preferences.setExperience(experience) : preferences.clearExperience());
    }
  }, [experience, me.isError, me.isLoading, savedExperience, savedWorkspace, session, workspace]);
  useEffect(()=>{if(!session||!workspace)return;const subscription=watchIncomingMessagePushToken(workspace.id);return()=>subscription.remove();},[session?.user.id,workspace?.id]);

  if (!ready) return <Center text="Restoring secure session…" />;
  if (!session) return <Login email={email} password={password} error={error} onEmail={setEmail} onPassword={setPassword} onError={setError} />;
  if (me.isLoading) return <Center text="Loading workspaces…" />;
  if (me.isError) return <ErrorState message={(me.error as Error).message} onRetry={() => me.refetch()} />;
  if (!workspaces.length || !workspace) return <NoWorkspace />;

  const experiences = allowedExperiences(workspace);
  const switchWorkspace = async (id: string) => {
    if (id === workspace.id || !workspaces.some((item) => item.id === id)) return;
    // All future tenant-scoped query keys must start with "tenant".
    await deactivateIncomingMessageNotifications([workspace.id]);
    clearBookingDraftForWorkspace(workspace.id);
    clearBookingDraftForWorkspace(id);
    clearForWorkspaceChange(client);
    setSavedWorkspace(id);
    setSavedExperience(null);
    await Promise.all([preferences.setWorkspace(id), preferences.clearExperience()]);
    await refreshAuthorizedWorkspaces(client, session.user.id);
  };
  const switchExperience = async (value: Experience) => {
    if (!experiences.includes(value)) return;
    if (value !== experience) clearForExperienceChange(client);
    setSavedExperience(value);
    await preferences.setExperience(value);
  };
  const openExperience = () => {
    if (experience === "office") router.replace({ pathname: "/office/[businessId]", params: { businessId: workspace.id } });
    if (experience === "technician") router.replace({ pathname: "/technician/[businessId]", params: { businessId: workspace.id } });
  };
  const homeLabel = experience === "office"
    ? "Office experience selected."
    : experience === "technician"
      ? "Technician experience selected."
      : "This workspace has no mobile experience available for this account.";

  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>{workspace.displayName}</Text>
      <Text style={styles.sectionTitle}>Workspace</Text>
      {workspaces.length > 1 && <View style={styles.list}>{workspaces.map((item) => {
        const selected = item.id === workspace.id;
        return <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => switchWorkspace(item.id)} style={[styles.choice, selected && styles.choiceSelected]}>
          <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{item.displayName}</Text>
        </Pressable>;
      })}</View>}
      <Text style={styles.sectionTitle}>Experience</Text>
      {experiences.length ? <View style={styles.list}>{experiences.map((item) => {
        const selected = item === experience;
        return <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => switchExperience(item)} style={[styles.choice, selected && styles.choiceSelected]}>
          <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>Use {item} experience</Text>
        </Pressable>;
      })}</View> : <Text style={styles.body}>No office or technician experience is assigned to this workspace.</Text>}
      <Text style={styles.body}>{homeLabel}</Text>
      <Text style={styles.body}>Connection verified: {workspaces.length} workspace(s)</Text>
      {["owner","admin","manager"].includes(workspace.membershipRole) && <Pressable accessibilityRole="button" onPress={()=>router.push({pathname:"/booking-settings/[businessId]" as never,params:{businessId:workspace.id}} as never)} style={styles.openDashboard}><Text style={styles.openDashboardText}>Booking notification settings</Text></Pressable>}
      {experience && <Pressable accessibilityRole="button" onPress={openExperience} style={styles.openDashboard}><Text style={styles.openDashboardText}>Open {experience} home</Text></Pressable>}
      <Button title="Refresh" onPress={() => me.refetch()} />
      <Button title="Enable incoming text notifications" onPress={async()=>{const result=await enableIncomingMessageNotifications(workspace.id);setNotificationMessage(result.kind==="registered"?"Incoming-text notifications enabled for this device.":result.message);}} />
      {notificationMessage&&<Text style={styles.body}>{notificationMessage}</Text>}
      <AppearanceSettings />
      <MobileDiagnostics />
      <Button title="Sign out" onPress={async () => { await clearPendingBooking(); await clearPendingMessage(); await deactivateIncomingMessageNotifications(workspaces.map(item=>item.id)); clearForAccountChange(client); await preferences.clear(); await supabase.auth.signOut(); }} />
    </ScrollView>
  </SafeAreaView>;
}

function AppearanceSettings(){
 const {preference,setPreference}=useAppTheme();
 return <View style={{gap:8}}><SectionHeader title="Appearance"/>
 {(["system","light","dark"] as const).map(value=><ButtonAction key={value} label={`${value[0].toUpperCase()+value.slice(1)}${preference===value?" · Selected":""}`} secondary={preference!==value} onPress={()=>setPreference(value)}/>)}
 </View>;
}

function MobileDiagnostics() {
 const styles=useStyles();

  const fields = [
    ["App version", Constants.nativeAppVersion ?? Constants.expoConfig?.version ?? "Unknown"],
    ["Native build", Constants.nativeBuildVersion ?? "Unknown"],
    ["EAS update ID", Updates.updateId ?? "Embedded bundle"],
    ["EAS channel", Updates.channel ?? "Unknown"],
    ["Runtime version", Updates.runtimeVersion ?? "Unknown"],
    ["Bundle source", Updates.isEmbeddedLaunch ? "Embedded" : "OTA update"],
  ];
  return <View style={{ gap: 6, paddingVertical: 12 }}>
    <Text style={styles.sectionTitle}>Mobile diagnostics</Text>
    {fields.map(([label, value]) => <Text key={label} selectable style={styles.body}>{label}: {value}</Text>)}
    <Button title="Copy diagnostics" onPress={() => { void Clipboard.setStringAsync(fields.map(([label, value]) => `${label}: ${value}`).join("\n")); }} />
  </View>;
}

function Login({ email, password, error, onEmail, onPassword, onError }: { email: string; password: string; error?: string; onEmail: (value: string) => void; onPassword: (value: string) => void; onError: (value?: string) => void }) {
 const styles=useStyles();

  const [passwordVisible, setPasswordVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submit = async () => {
    const normalizedEmail = email.trim();
    if (!normalizedEmail || !password) {
      onError("Enter your email and password to sign in.");
      return;
    }
    setSubmitting(true);
    onError(undefined);
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
    setSubmitting(false);
    if (signInError) onError("Sign-in failed. Check your email and password.");
  };
  const openForgotPassword = async () => {
    const origin = process.env.EXPO_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ?? "https://servonas.com";
    try {
      await Linking.openURL(`${origin}/forgot-password`);
    } catch {
      onError("Unable to open password recovery. Please try again.");
    }
  };
  const clearError = () => onError(undefined);
  return <SafeAreaView style={styles.loginSafe}>
    <KeyboardAvoidingView style={styles.loginKeyboard} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.loginScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.loginContent}>
          <View style={styles.brand}>
            <Image source={icon} style={styles.logo} accessibilityLabel="Servonas" />
            <Text style={styles.wordmark}>Servonas</Text>
            <Text style={styles.welcome}>Welcome back</Text>
            <Text style={styles.loginDescription}>Sign in to manage your work with confidence.</Text>
          </View>
          <View style={styles.form}>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Email address</Text>
              <TextInput
                style={styles.loginInput}
                placeholder="you@company.com"
                placeholderTextColor="#64748B"
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="username"
                value={email}
                onChangeText={(value) => { onEmail(value); clearError(); }}
                editable={!submitting}
                returnKeyType="next"
                accessibilityLabel="Email address"
              />
            </View>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Password</Text>
              <View style={styles.passwordField}>
                <TextInput
                  style={[styles.loginInput, styles.passwordInput]}
                  placeholder="Enter your password"
                  placeholderTextColor="#64748B"
                  secureTextEntry={!passwordVisible}
                  autoComplete="current-password"
                  textContentType="password"
                  value={password}
                  onChangeText={(value) => { onPassword(value); clearError(); }}
                  editable={!submitting}
                  returnKeyType="go"
                  onSubmitEditing={() => void submit()}
                  accessibilityLabel="Password"
                />
                <Pressable accessibilityRole="button" accessibilityLabel={passwordVisible ? "Hide password" : "Show password"} onPress={() => setPasswordVisible((visible) => !visible)} disabled={submitting} style={styles.passwordToggle} hitSlop={8}>
                  <Text style={styles.passwordToggleText}>{passwordVisible ? "Hide" : "Show"}</Text>
                </Pressable>
              </View>
            </View>
            <Pressable accessibilityRole="link" onPress={() => void openForgotPassword()} disabled={submitting} style={styles.forgotPassword}>
              <Text style={styles.forgotPasswordText}>Forgot password?</Text>
            </Pressable>
            {error ? <View accessibilityRole="alert" style={styles.errorBox}><Text style={styles.errorText}>{error}</Text></View> : null}
            <Pressable accessibilityRole="button" accessibilityLabel="Sign in" accessibilityState={{ disabled: submitting, busy: submitting }} onPress={() => void submit()} disabled={submitting} style={[styles.signInButton, submitting && styles.signInButtonDisabled]}>
              {submitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.signInButtonText}>Sign in</Text>}
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

function Center({ text }: { text: string }) {
 const styles=useStyles();
 return <View style={styles.container}><ActivityIndicator /><Text style={styles.body}>{text}</Text></View>; }
function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
 const styles=useStyles();
 return <SafeAreaView style={styles.container}><Text style={styles.body}>{message}</Text><Button title="Retry" onPress={onRetry} /><Button title="Sign out" onPress={() => supabase.auth.signOut()} /></SafeAreaView>; }
function NoWorkspace() {
 const styles=useStyles();
 return <SafeAreaView style={styles.container}><Text style={styles.title}>No workspace access</Text><Text style={styles.body}>You are signed in, but this account has no active Servonas membership.</Text><Button title="Sign out" onPress={() => supabase.auth.signOut()} /></SafeAreaView>; }

const useStyles=createThemedStyles((colors)=>StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  container: { alignItems: "center", flex: 1, justifyContent: "center", padding: 24 },
  loginSafe: { backgroundColor: colors.card, flex: 1 },
  loginKeyboard: { flex: 1 },
  loginScroll: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 24, paddingVertical: 32 },
  loginContent: { alignSelf: "center", maxWidth: 440, width: "100%" },
  brand: { alignItems: "center", marginBottom: 36 },
  logo: { height: 68, marginBottom: 16, resizeMode: "contain", width: 68 },
  wordmark: { color: colors.navy, fontSize: 25, fontWeight: "800", letterSpacing: -0.5 },
  welcome: { color: colors.navy, fontSize: 28, fontWeight: "700", letterSpacing: -0.7, marginTop: 28 },
  loginDescription: { color: colors.muted, fontSize: 16, lineHeight: 23, marginTop: 8, textAlign: "center" },
  form: { gap: 18 },
  fieldGroup: { gap: 8 },
  label: { color: colors.navy, fontSize: 14, fontWeight: "700" },
  loginInput: { backgroundColor: colors.background, borderColor: colors.border, borderRadius: 14, borderWidth: 1, color: colors.navy, fontSize: 16, minHeight: 54, paddingHorizontal: 16 },
  passwordField: { position: "relative" },
  passwordInput: { paddingRight: 68 },
  passwordToggle: { alignItems: "center", bottom: 0, justifyContent: "center", position: "absolute", right: 14, top: 0 },
  passwordToggleText: { color: colors.blue, fontSize: 14, fontWeight: "700" },
  forgotPassword: { alignSelf: "flex-end", marginTop: -4, minHeight: 28, justifyContent: "center" },
  forgotPasswordText: { color: colors.blue, fontSize: 14, fontWeight: "700" },
  errorBox: { backgroundColor: colors.dangerSurface, borderColor: colors.border, borderRadius: 12, borderWidth: 1, padding: 12 },
  errorText: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  signInButton: { alignItems: "center", backgroundColor: colors.blue, borderRadius: 14, justifyContent: "center", minHeight: 54, shadowColor: colors.blue, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.2, shadowRadius: 12 },
  signInButtonDisabled: { backgroundColor: colors.softBlue, shadowOpacity: 0 },
  signInButtonText: { color: colors.onPrimary, fontSize: 16, fontWeight: "800" },
  content: { padding: 24, gap: 12 },
  title: { color: colors.navy, fontSize: 32, fontWeight: "700" },
  sectionTitle: { color: colors.navy, fontSize: 18, fontWeight: "700", marginTop: 8 },
  body: { color: colors.muted, marginTop: 12, textAlign: "center" },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 12, width: "100%" },
  list: { width: "100%", gap: 8 },
  choice: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
  choiceSelected: { borderColor: colors.blue, backgroundColor: colors.softBlue },
  choiceText: { color: colors.navy, fontSize: 16 },
  choiceTextSelected: { fontWeight: "700", color: colors.blue },
  openDashboard: { alignItems: "center", backgroundColor: colors.blue, borderRadius: 10, justifyContent: "center", minHeight: 48, marginTop: 8 },
  openDashboardText: { color: colors.onPrimary, fontSize: 16, fontWeight: "700" },
}));
