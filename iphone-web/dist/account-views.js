"use strict";

function renderAccount() {
  const { user, profile, status, request, isAdmin } = account.state;
  $("account-guest").classList.toggle("hidden", !!user);
  $("account-signed").classList.toggle("hidden", !user);
  $("admin-area").classList.toggle("hidden", !isAdmin);
  $("account-delete").classList.toggle("hidden", isAdmin);
  $("header-badge").textContent = user ? "SIGNED IN" : "WEB PREVIEW";
  $("google-sign-in").disabled = !account.state.googleEnabled;
  $("google-sign-in").classList.toggle(
    "hidden",
    account.state.googleButtonReady,
  );
  $("registration-availability").textContent = !account.state.googleChecked
    ? "Checking whether Google sign-in is ready. Guest replay is open to everyone."
    : account.state.googleEnabled
      ? "Google sign-in is ready. Your Google email is verified; complete your profile after signing in."
      : "Google sign-in is being configured. Guest replay is open to everyone in the meantime.";
  if (!user) return;
  $("account-greeting").textContent = profile
    ? `Hello, ${profile.first_name || profile.full_name.split(/\s+/)[0]}`
    : "Complete your profile";
  const premium =
    status?.pro_until && Date.parse(status.pro_until) > Date.now();
  $("account-plan").textContent = !profile
    ? "Finish your registration below to activate cloud flight history."
    : premium
      ? `Premium access until ${new Date(status.pro_until).toLocaleDateString()}. ${status.count} of ${status.pro_limit} cloud flights used.`
      : `Free account: ${status?.count ?? 0} of ${status?.free_limit ?? 3} cloud flights used.`;
  $("account-profile-note").textContent = profile
    ? `Registered as ${profile.email}. Your flight history belongs to this account.`
    : "Save your name and country to activate cloud flight history.";
  const googleName = (
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    ""
  )
    .trim()
    .split(/\s+/);
  $("profile-first-name").value =
    profile?.first_name ||
    user.user_metadata?.given_name ||
    googleName[0] ||
    "";
  $("profile-middle-name").value = profile?.middle_name || "";
  $("profile-last-name").value =
    profile?.last_name ||
    user.user_metadata?.family_name ||
    googleName.slice(1).join(" ") ||
    "";
  $("profile-country").value = profile?.country || "";
  $("profile-phone").value = profile?.phone || "";
  $("premium-area").classList.toggle("hidden", !!premium || isAdmin);
  $("premium-request").disabled = !profile || !!request;
  $("premium-status").textContent =
    request?.status === "pending"
      ? "Your request is waiting for approval."
      : request?.status === "declined"
        ? "Your request was declined. Contact the club owner if you need access."
        : "Premium access is granted by the club owner, at no charge.";
  if (isAdmin)
    void renderAdmin().catch((error) => {
      $("account-status").textContent =
        `Could not load members: ${error.message}`;
    });
}
async function renderAdmin() {
  const members = await account.adminDirectory(),
    list = $("admin-list");
  list.replaceChildren();
  if (!members.length) {
    list.textContent = "No registered members yet.";
    return;
  }
  for (const member of members) {
    const card = document.createElement("div");
    card.className = "member-row";
    const name = document.createElement("strong");
    name.textContent = member.full_name;
    card.append(name);
    const detail = document.createElement("small");
    detail.textContent = `${member.email} · ${member.country}${member.phone ? ` · ${member.phone}` : ""}`;
    card.append(detail);
    const active =
      member.pro_until && Date.parse(member.pro_until) > Date.now();
    const status = document.createElement("small");
    status.textContent = active
      ? `Premium until ${new Date(member.pro_until).toLocaleDateString()}`
      : member.request?.status === "pending"
        ? "Premium requested"
        : "Free account";
    card.append(status);
    const button = document.createElement("button");
    button.className = "secondary";
    button.textContent = active
      ? "Revoke premium"
      : "Approve premium for one year";
    button.addEventListener(
      "click",
      () =>
        void account
          .setPremium(member.owner_id, !active)
          .then(() => renderAdmin())
          .catch((error) => notify(error.message)),
    );
    card.append(button);
    list.append(card);
  }
}

async function renderAdminFlights() {
  const list = $("admin-flight-list");
  list.textContent = "Loading cloud flight logs…";
  const data = await account.adminExport();
  list.replaceChildren();
  const people = new Map(
    data.members.map((member) => [member.owner_id, member]),
  );
  if (!data.flights.length) {
    list.textContent = "No cloud flight logs yet.";
    return;
  }
  for (const row of data.flights) {
    const item = {
      ...row.document,
      id: row.id,
      state: "ready",
      demo: false,
      saved: true,
      ownerId: row.owner_id,
      cloudSaved: true,
    };
    const entry = document.createElement("div");
    entry.className = "group-entry";
    const title = document.createElement("strong");
    title.textContent = item.name;
    entry.append(title);
    const pilot = people.get(row.owner_id);
    const meta = document.createElement("small");
    meta.className = "group-meta";
    meta.textContent = `${pilot?.full_name || "Unknown member"} · ${new Date(row.created_at).toLocaleString()} · ${item.fixes.length} fixes`;
    entry.append(meta);
    const actions = document.createElement("div");
    actions.className = "group-actions";
    actions.append(
      groupButton("Replay", () => selectFlight(item)),
      groupButton("Download", () => chooseExport(item)),
    );
    entry.append(actions);
    list.append(entry);
  }
}
function groupButton(label, action) {
  const button = document.createElement("button");
  button.className = "secondary";
  button.textContent = label;
  button.addEventListener(
    "click",
    () =>
      void Promise.resolve()
        .then(action)
        .catch((error) => notify(error.message)),
  );
  return button;
}
async function renderGroups() {
  const signed = !!account.state.user && !!account.state.profile;
  $("groups-guest").classList.toggle("hidden", signed);
  $("groups-signed").classList.toggle("hidden", !signed);
  const list = $("group-list");
  list.replaceChildren();
  if (!signed) return;
  const groups = await account.groups();
  if (!groups.length) {
    const p = document.createElement("p");
    p.textContent = "No groups yet. Create one or enter an invite code.";
    list.append(p);
  }
  for (const group of groups) {
    const card = document.createElement("div");
    card.className = "card";
    const title = document.createElement("h2");
    title.textContent = group.name;
    card.append(title);
    const meta = document.createElement("p");
    meta.className = "group-meta";
    meta.textContent = `${group.status || "Active"} · ${group.role || "member"} · ${group.member_count} approved members`;
    card.append(meta);
    if (group.invite_code) {
      const code = document.createElement("p");
      code.className = "group-meta";
      code.textContent = `Invite code: ${group.invite_code} — share privately with members`;
      card.append(code);
    }
    if (group.status === "active") {
      const actions = document.createElement("div");
      actions.className = "group-actions";
      actions.append(
        groupButton("View shared logs", () => renderGroupLogs(group.id, card)),
      );
      if (group.role === "manager" || group.role === "admin")
        actions.append(
          groupButton("Review members", () =>
            renderGroupMembers(group.id, card),
          ),
        );
      card.append(actions);
    }
    list.append(card);
  }
}
async function renderGroupMembers(groupId, card) {
  card.querySelector(".group-details")?.remove();
  const box = document.createElement("div");
  box.className = "group-details";
  const members = await account.groupMembers(groupId);
  for (const member of members) {
    const row = document.createElement("div");
    row.className = "group-entry";
    const name = document.createElement("strong");
    name.textContent = `${member.first_name} ${member.last_name}`;
    row.append(name);
    const detail = document.createElement("small");
    detail.className = "group-meta";
    detail.textContent = `${member.email} · ${member.status} · ${member.role}`;
    row.append(detail);
    if (member.role === "member")
      row.append(
        groupButton(
          member.status === "active" ? "Remove from group" : "Approve member",
          async () => {
            await account.decideGroupMember(
              groupId,
              member.owner_id,
              member.status !== "active",
            );
            await renderGroupMembers(groupId, card);
          },
        ),
      );
    box.append(row);
  }
  card.append(box);
}
async function renderGroupLogs(groupId, card) {
  card.querySelector(".group-details")?.remove();
  const box = document.createElement("div");
  box.className = "group-details";
  const logs = await account.groupLogs(groupId);
  if (!logs.length) {
    box.textContent = "No flights shared into this group yet.";
    card.append(box);
    return;
  }
  for (const row of logs) {
    const item = {
      ...row.document,
      id: row.flight_id,
      state: "ready",
      demo: false,
      saved: true,
      ownerId: row.owner_id,
      cloudSaved: true,
    };
    const entry = document.createElement("div");
    entry.className = "group-entry";
    const title = document.createElement("strong");
    title.textContent = item.name;
    entry.append(title);
    const meta = document.createElement("small");
    meta.className = "group-meta";
    meta.textContent = `${row.first_name} ${row.last_name} · ${new Date(row.submitted_at).toLocaleString()} · ${item.fixes.length} fixes`;
    entry.append(meta);
    const actions = document.createElement("div");
    actions.className = "group-actions";
    actions.append(
      groupButton("Replay", () => selectFlight(item)),
      groupButton("Download", () => chooseExport(item)),
    );
    entry.append(actions);
    box.append(entry);
  }
  card.append(box);
}
async function shareFlightToGroup(item) {
  if (!item.cloudSaved)
    throw new Error("Wait for this flight's cloud sync before sharing it.");
  const groups = (await account.groups()).filter(
    (group) => group.status === "active" && group.role !== "admin",
  );
  if (!groups.length) throw new Error("Join or create a group first.");
  const backdrop = document.createElement("div");
  backdrop.className = "dialog-backdrop";
  const panel = document.createElement("div");
  panel.className = "dialog";
  const heading = document.createElement("h2");
  heading.textContent = "Share flight to a group";
  panel.append(heading);
  for (const group of groups) {
    const button = document.createElement("button");
    button.textContent = group.name;
    button.addEventListener(
      "click",
      () =>
        void account
          .submitGroupFlight(group.id, item.id)
          .then(() => {
            backdrop.remove();
            notify(`Flight shared with ${group.name}.`);
          })
          .catch((error) => notify(error.message)),
    );
    panel.append(button);
  }
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => backdrop.remove());
  panel.append(cancel);
  backdrop.append(panel);
  document.body.append(backdrop);
}
