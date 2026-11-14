"use strict";

const account = (() => {
  const config = window.SOARTRACE_SUPABASE_CONFIG || {};
  const PROFILE_COLUMNS =
    "owner_id,email,full_name,first_name,middle_name,last_name," +
    "country,phone,created_at";
  const client =
    config.url?.startsWith("https://") &&
    config.key?.startsWith("sb_publishable_") &&
    window.supabase
      ? window.supabase.createClient(config.url, config.key, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
          },
        })
      : null;
  const state = {
    user: null,
    profile: null,
    status: null,
    request: null,
    isAdmin: false,
    googleEnabled: false,
    googleChecked: false,
    googleButtonReady: false,
  };
  let onChange = () => {};

  function requiredClient() {
    if (!client)
      throw new Error("Accounts are not configured on this preview.");
    return client;
  }
  function requiredUser() {
    if (!state.user) throw new Error("Sign in to save flight history.");
    return state.user;
  }
  function check(error) {
    if (error) throw error;
  }
  /** Complete registration details saved before Google sign-in. */
  async function completePendingProfile() {
    const pendingText = sessionStorage.getItem("soartrace-pending-profile");
    if (!pendingText) return;
    try {
      const pendingProfile = JSON.parse(pendingText);
      if (pendingProfile.email === state.user.email) {
        await saveProfile(pendingProfile, false);
        sessionStorage.removeItem("soartrace-pending-profile");
      }
    } catch (error) {
      console.warn("Profile completion needs attention", error);
    }
  }

  /** Read this member's profile, library status and access privileges. */
  async function loadMemberState(ownerId) {
    const [profile, status, request, admin] = await Promise.all([
      client
        .from("member_profiles")
        .select(PROFILE_COLUMNS)
        .eq("owner_id", ownerId)
        .maybeSingle(),
      client.rpc("library_status", { p_expected_owner: ownerId }),
      client
        .from("access_requests")
        .select("status,requested_at")
        .eq("owner_id", ownerId)
        .maybeSingle(),
      client
        .from("app_admins")
        .select("owner_id")
        .eq("owner_id", ownerId)
        .maybeSingle(),
    ]);
    for (const result of [profile, status, request, admin]) {
      check(result.error);
    }
    state.profile = profile.data;
    state.status = status.data;
    state.request = request.data;
    state.isAdmin = !!admin.data;
  }

  /** Recover a profile from earlier sign-in metadata when available. */
  async function recoverMetadataProfile(ownerId) {
    if (state.profile) return;
    const metadata = state.user.user_metadata || {};
    if (!metadata.display_name || !metadata.country) return;
    await saveProfile(
      {
        full_name: metadata.display_name,
        country: metadata.country,
        phone: metadata.phone || "",
      },
      false,
    );
    const completed = await client
      .from("member_profiles")
      .select(PROFILE_COLUMNS)
      .eq("owner_id", ownerId)
      .maybeSingle();
    check(completed.error);
    state.profile = completed.data;
  }

  /** Refresh the active session and all account-specific screen data. */
  async function refresh() {
    if (!client) {
      onChange();
      return;
    }
    const {
      data: { session },
      error,
    } = await client.auth.getSession();
    check(error);
    state.user = session?.user || null;
    state.profile = null;
    state.status = null;
    state.request = null;
    state.isAdmin = false;
    if (state.user) {
      await completePendingProfile();
      await loadMemberState(state.user.id);
      await recoverMetadataProfile(state.user.id);
    }
    onChange();
  }
  async function init(callback) {
    onChange = callback;
    if (client)
      client.auth.onAuthStateChange(() =>
        setTimeout(
          () =>
            void refresh().catch((error) =>
              console.warn("Account refresh failed", error),
            ),
          0,
        ),
      );
    await Promise.all([refresh(), checkGoogleAvailability()]);
    if (state.googleEnabled && config.googleClientId)
      void mountGoogleButton(
        document.getElementById("google-sign-in-container"),
      ).catch((error) => console.warn("Google button unavailable", error));
  }
  /** Load Google's button library once when the provider is available. */
  async function loadGoogleButtonLibrary() {
    if (!window.google?.accounts?.id) {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        script.onload = resolve;
        script.onerror = () =>
          reject(new Error("Google sign-in could not load."));
        document.head.append(script);
      });
    }
  }

  /** Create the nonce and SHA-256 digest required by Supabase OAuth. */
  async function makeGoogleNonce() {
    const nonce = btoa(
      String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
    );
    const hash = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(nonce),
    );
    const hashedNonce = Array.from(new Uint8Array(hash), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    return { nonce, hashedNonce };
  }

  /** Exchange a Google ID token for an active Supabase session. */
  async function acceptGoogleCredential(response, nonce) {
    try {
      if (!response.credential) {
        throw new Error("Google did not return a sign-in token.");
      }
      const { error } = await requiredClient().auth.signInWithIdToken({
        provider: "google",
        token: response.credential,
        nonce,
      });
      check(error);
      await refresh();
    } catch (error) {
      document.getElementById("account-status").textContent =
        `Google sign-in failed: ${error.message}`;
    }
  }

  /** Mount Google's button after the provider and client ID are ready. */
  async function mountGoogleButton(element) {
    if (
      !element ||
      !state.googleEnabled ||
      !/^[\w-]+\.apps\.googleusercontent\.com$/.test(
        config.googleClientId || "",
      )
    )
      return;
    await loadGoogleButtonLibrary();
    const { nonce, hashedNonce } = await makeGoogleNonce();
    window.google.accounts.id.initialize({
      client_id: config.googleClientId,
      nonce: hashedNonce,
      ux_mode: "popup",
      callback: (response) => void acceptGoogleCredential(response, nonce),
    });
    window.google.accounts.id.renderButton(element, {
      theme: "filled_black",
      size: "large",
      text: "continue_with",
      width: 300,
    });
    state.googleButtonReady = true;
    onChange();
  }
  async function checkGoogleAvailability() {
    if (!client) {
      state.googleChecked = true;
      onChange();
      return false;
    }
    try {
      const response = await fetch(`${config.url}/auth/v1/settings`, {
        headers: { apikey: config.key },
      });
      if (!response.ok) throw new Error("Could not check sign-in settings.");
      const settings = await response.json();
      state.googleEnabled = settings.external?.google === true;
    } catch (error) {
      state.googleEnabled = false;
      console.warn("Google sign-in availability check failed", error);
    }
    state.googleChecked = true;
    onChange();
    return state.googleEnabled;
  }
  async function signInWithGoogle() {
    if (!(await checkGoogleAvailability()))
      throw new Error(
        "Google sign-in is still being configured. Try again later.",
      );
    const { error } = await requiredClient().auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.location.origin + window.location.pathname,
      },
    });
    check(error);
  }
  function registrationValues(values) {
    const email = values.email.trim().toLowerCase(),
      full_name = values.full_name.trim(),
      country = values.country.trim(),
      phone = values.phone.trim() || null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new Error("Enter a valid email address.");
    if (!full_name || full_name.length > 80)
      throw new Error("Enter your name (up to 80 characters).");
    if (country.length < 2 || country.length > 80)
      throw new Error("Enter your country.");
    if (phone && (phone.length < 6 || phone.length > 25))
      throw new Error("Enter a valid phone number or leave it blank.");
    return { email, full_name, country, phone };
  }
  async function register(values) {
    const details = registrationValues(values);
    if (values.password.length < 8)
      throw new Error("Choose a password with at least 8 characters.");
    sessionStorage.setItem(
      "soartrace-pending-profile",
      JSON.stringify(details),
    );
    const { data, error } = await requiredClient().auth.signUp({
      email: details.email,
      password: values.password,
      options: {
        emailRedirectTo: window.location.origin + window.location.pathname,
        data: {
          display_name: details.full_name,
          country: details.country,
          phone: details.phone,
        },
      },
    });
    check(error);
    if (data.session) await refresh();
  }
  async function signIn(email, password) {
    const { error } = await requiredClient().auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    check(error);
    await refresh();
  }
  async function sendLink(email) {
    const { error } = await requiredClient().auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: {
        shouldCreateUser: false,
        emailRedirectTo: window.location.origin + window.location.pathname,
      },
    });
    check(error);
  }
  async function setPassword(password) {
    requiredUser();
    if (password.length < 8) throw new Error("Use at least 8 characters.");
    const { error } = await requiredClient().auth.updateUser({ password });
    check(error);
  }
  async function saveProfile(values, refreshAfter = true) {
    const user = requiredUser();
    const oldName = (values.full_name || "").trim().split(/\s+/);
    const first_name = (values.first_name || oldName[0] || "").trim();
    const middle_name = (values.middle_name || "").trim();
    const last_name = (
      values.last_name ||
      oldName.slice(1).join(" ") ||
      oldName[0] ||
      ""
    ).trim();
    const country = (values.country || "").trim();
    if (
      !first_name ||
      !last_name ||
      first_name.length > 80 ||
      middle_name.length > 80 ||
      last_name.length > 80
    )
      throw new Error("Enter your first and last name.");
    if (country.length < 2 || country.length > 80)
      throw new Error("Enter your country.");
    const phone = values.phone?.trim() || null;
    if (phone && (phone.length < 6 || phone.length > 25))
      throw new Error("Enter a valid phone number or leave it blank.");
    const full_name = [first_name, middle_name, last_name]
      .filter(Boolean)
      .join(" ");
    if (full_name.length > 80)
      throw new Error("Keep your combined name under 80 characters.");
    const { error } = await requiredClient().from("member_profiles").upsert(
      {
        owner_id: user.id,
        email: user.email,
        full_name,
        first_name,
        middle_name,
        last_name,
        country,
        phone,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "owner_id" },
    );
    check(error);
    if (refreshAfter) await refresh();
  }
  async function signOut() {
    const { error } = await requiredClient().auth.signOut();
    check(error);
    await refresh();
  }
  async function deleteAccount() {
    const user = requiredUser();
    const { data, error } =
      await requiredClient().functions.invoke("delete-account");
    check(error);
    if (!data?.deleted)
      throw new Error("Account deletion did not finish. Please retry.");
    await client.auth.signOut({ scope: "local" });
    await refresh();
    return user.id;
  }
  async function saveFlight(item) {
    const user = requiredUser();
    if (!state.profile)
      throw new Error("Complete your profile before saving flights.");
    const document = {
      schema: "soartrace/1",
      id: item.id,
      name: item.name,
      createdAt: item.createdAt,
      demo: false,
      source: item.source,
      launchType: item.launchType || null,
      calibration: item.calibration || null,
      manualEvents: item.manualEvents || [],
      fixes: item.fixes,
    };
    const { error } = await requiredClient().rpc("save_flight", {
      p_id: item.id,
      p_document: document,
      p_expected_owner: user.id,
    });
    check(error);
    return refresh();
  }
  async function cloudFlights() {
    const user = requiredUser();
    const { data, error } = await requiredClient()
      .from("flights")
      .select("id,document,created_at")
      .eq("owner_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100);
    check(error);
    return (data || [])
      .filter(
        (row) =>
          row.document?.schema === "soartrace/1" &&
          Array.isArray(row.document.fixes),
      )
      .map((row) => ({
        id: row.id,
        name: row.document.name,
        createdAt: row.document.createdAt,
        state: "ready",
        demo: false,
        saved: true,
        ownerId: user.id,
        cloudSaved: true,
        source: row.document.source,
        launchType: row.document.launchType,
        calibration: row.document.calibration,
        manualEvents: row.document.manualEvents || [],
        fixes: row.document.fixes,
      }));
  }
  async function deleteFlight(id) {
    const user = requiredUser();
    const { error } = await requiredClient()
      .from("flights")
      .delete()
      .eq("id", id)
      .eq("owner_id", user.id);
    check(error);
    await refresh();
  }
  async function saveReview(id, events) {
    requiredUser();
    const { error } = await requiredClient().rpc("update_flight_review", {
      p_flight: id,
      p_events: events,
    });
    check(error);
  }
  async function requestPremium() {
    const user = requiredUser();
    const { error } = await requiredClient()
      .from("access_requests")
      .insert({ owner_id: user.id });
    check(error);
    await refresh();
  }
  async function adminDirectory() {
    if (!state.isAdmin)
      throw new Error("Only an account approver can view members.");
    const [profiles, requests, entitlements] = await Promise.all([
      client
        .from("member_profiles")
        .select(
          "owner_id,email,full_name,first_name,middle_name,last_name,country,phone,created_at",
        )
        .order("created_at", { ascending: false })
        .limit(200),
      client
        .from("access_requests")
        .select("owner_id,status,requested_at")
        .limit(200),
      client.from("entitlements").select("owner_id,pro_until").limit(200),
    ]);
    for (const result of [profiles, requests, entitlements])
      check(result.error);
    return (profiles.data || []).map((profile) => ({
      ...profile,
      request: (requests.data || []).find(
        (row) => row.owner_id === profile.owner_id,
      ),
      pro_until:
        (entitlements.data || []).find(
          (row) => row.owner_id === profile.owner_id,
        )?.pro_until || null,
    }));
  }
  async function setPremium(ownerId, approved) {
    if (!state.isAdmin)
      throw new Error("Only an account approver can change access.");
    const pro_until = approved
      ? new Date(Date.now() + 366 * 24 * 60 * 60 * 1000).toISOString()
      : null;
    const { error } = await requiredClient()
      .from("entitlements")
      .upsert(
        { owner_id: ownerId, pro_until, checked_at: new Date().toISOString() },
        { onConflict: "owner_id" },
      );
    check(error);
    const status = approved ? "approved" : "declined";
    const { error: requestError } = await client
      .from("access_requests")
      .update({
        status,
        decided_at: new Date().toISOString(),
        decided_by: state.user.id,
      })
      .eq("owner_id", ownerId);
    check(requestError);
    await refresh();
  }
  async function groups() {
    const { data, error } = await requiredClient().rpc(
      "flight_group_dashboard",
    );
    check(error);
    return data || [];
  }
  async function createGroup(name) {
    requiredUser();
    const { error } = await requiredClient().rpc("create_flight_group", {
      p_name: name.trim(),
    });
    check(error);
  }
  async function joinGroup(code) {
    requiredUser();
    const { data, error } = await requiredClient().rpc("request_flight_group", {
      p_code: code.trim(),
    });
    check(error);
    return data;
  }
  async function groupMembers(groupId) {
    const { data, error } = await requiredClient().rpc("flight_group_members", {
      p_group: groupId,
    });
    check(error);
    return data || [];
  }
  async function decideGroupMember(groupId, memberId, approve) {
    const { error } = await requiredClient().rpc("decide_flight_group_member", {
      p_group: groupId,
      p_member: memberId,
      p_approve: approve,
    });
    check(error);
  }
  async function submitGroupFlight(groupId, flightId) {
    const { error } = await requiredClient().rpc("submit_flight_group_log", {
      p_group: groupId,
      p_flight: flightId,
    });
    check(error);
  }
  async function groupLogs(groupId) {
    const { data, error } = await requiredClient().rpc("flight_group_logs", {
      p_group: groupId,
    });
    check(error);
    return data || [];
  }
  async function adminExport() {
    if (!state.isAdmin)
      throw new Error("Only the app owner can export all records.");
    async function pages(table, columns) {
      const all = [];
      for (let offset = 0; ; offset += 250) {
        const { data, error } = await client
          .from(table)
          .select(columns)
          .range(offset, offset + 249);
        check(error);
        all.push(...(data || []));
        if ((data || []).length < 250) break;
      }
      return all;
    }
    const [members, flights, groups] = await Promise.all([
      pages(
        "member_profiles",
        "owner_id,email,first_name,middle_name,last_name,full_name,country,phone,created_at",
      ),
      pages("flights", "id,owner_id,document,created_at"),
      requiredClient()
        .rpc("flight_group_dashboard")
        .then(({ data, error }) => {
          check(error);
          return data || [];
        }),
    ]);
    const groupRecords = await Promise.all(
      groups.map(async (group) => ({
        ...group,
        members: await groupMembers(group.id),
        flight_refs: (await groupLogs(group.id)).map((row) => ({
          flight_id: row.flight_id,
          owner_id: row.owner_id,
          submitted_at: row.submitted_at,
        })),
      })),
    );
    return {
      schema: "soartrace-owner-export/1",
      exportedAt: new Date().toISOString(),
      members,
      flights,
      groups: groupRecords,
    };
  }
  return {
    state,
    init,
    refresh,
    checkGoogleAvailability,
    signInWithGoogle,
    register,
    signIn,
    sendLink,
    setPassword,
    saveProfile,
    signOut,
    deleteAccount,
    saveFlight,
    cloudFlights,
    deleteFlight,
    saveReview,
    requestPremium,
    adminDirectory,
    setPremium,
    groups,
    createGroup,
    joinGroup,
    groupMembers,
    decideGroupMember,
    submitGroupFlight,
    groupLogs,
    adminExport,
  };
})();
