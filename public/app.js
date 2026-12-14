import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

// The publishable key is safe in the browser: every table is protected by
// Row Level Security policies (see supabase/schema.sql), so a user can only
// ever reach rows they own.
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

// ---------- State ----------
const state = {
  session: null,
  lists: [],          // [{ id, name, created_at, items: [{ done }] }]
  list: null,         // the list being viewed
  items: [],          // [{ id, text, done, created_at }]
  filter: "all",      // "all" | "open" | "done"
  editingItemId: null,
  renamingListId: null,
};

// Bumped on every navigation, so a slow response for an old page is ignored.
let navToken = 0;

// ---------- Elements ----------
const $ = (selector) => document.querySelector(selector);

const el = {
  loading: $("#loading"),
  topbar: $("#topbar"),
  userEmail: $("#user-email"),
  logoutBtn: $("#logout-btn"),
  main: $("#main"),
  views: {
    auth: $("#auth-view"),
    lists: $("#lists-view"),
    list: $("#list-view"),
  },
  // auth
  authTitle: $("#auth-title"),
  authLede: $("#auth-lede"),
  authForm: $("#auth-form"),
  email: $("#email"),
  password: $("#password"),
  passwordHint: $("#password-hint"),
  authError: $("#auth-error"),
  authSubmit: $("#auth-submit"),
  authSwitch: $("#auth-switch"),
  // lists
  newListForm: $("#new-list-form"),
  newListInput: $("#new-list-input"),
  listsError: $("#lists-error"),
  lists: $("#lists"),
  listsEmpty: $("#lists-empty"),
  // one list
  listMissing: $("#list-missing"),
  listBody: $("#list-body"),
  listTitle: $("#list-title"),
  listActions: $("#list-actions"),
  renameListBtn: $("#rename-list-btn"),
  deleteListBtn: $("#delete-list-btn"),
  renameListForm: $("#rename-list-form"),
  renameListInput: $("#rename-list-input"),
  openCount: $("#open-count"),
  newItemForm: $("#new-item-form"),
  newItemInput: $("#new-item-input"),
  itemsError: $("#items-error"),
  filters: document.querySelectorAll(".filter"),
  clearDoneBtn: $("#clear-done-btn"),
  items: $("#items"),
  itemsEmpty: $("#items-empty"),
  // shared
  confirmDialog: $("#confirm-dialog"),
  confirmTitle: $("#confirm-title"),
  confirmMessage: $("#confirm-message"),
  confirmOk: $("#confirm-ok"),
  toast: $("#toast"),
};

// ---------- Small helpers ----------

// Builds an element without innerHTML, so user text can never inject markup.
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key in node && key !== "list") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

let toastTimer;
function toast(message) {
  el.toast.textContent = message;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, 4000);
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function openCountText(items) {
  const open = items.filter((i) => !i.done).length;
  return `${open} open`;
}

// Resolves true if the person confirms, false otherwise.
function confirmAction({ title, message, okLabel = "Delete" }) {
  el.confirmTitle.textContent = title;
  el.confirmMessage.textContent = message;
  el.confirmOk.textContent = okLabel;
  el.confirmDialog.returnValue = "";
  el.confirmDialog.showModal();
  return new Promise((resolve) => {
    el.confirmDialog.addEventListener(
      "close",
      () => resolve(el.confirmDialog.returnValue === "ok"),
      { once: true },
    );
  });
}

// Keeps keyboard focus on the "same" control after a list is re-rendered.
function rerenderKeepingFocus(render) {
  const key = document.activeElement?.dataset?.focusKey;
  render();
  if (key) document.querySelector(`[data-focus-key="${CSS.escape(key)}"]`)?.focus();
}

function friendlyError(error, fallback = "Something went wrong. Please try again.") {
  if (!error) return fallback;
  if (error.message?.includes("Failed to fetch")) return "Can't reach the server. Check your connection and try again.";
  return fallback;
}

// ---------- Views and routing ----------

function showView(name) {
  el.loading.hidden = true;
  for (const [key, view] of Object.entries(el.views)) view.hidden = key !== name;
  el.topbar.hidden = name === "auth";
  if (state.session) el.userEmail.textContent = state.session.user.email ?? "";
}

function setHash(hash) {
  // replaceState does not fire "hashchange", so routing stays in our hands.
  history.replaceState(null, "", hash);
}

function route() {
  navToken++;
  const hash = location.hash || "#/";

  if (!state.session) {
    // Signed-out visitors never see list data; send them to log in.
    if (hash !== "#/signup" && hash !== "#/login") setHash("#/login");
    showAuth(hash === "#/signup" ? "signup" : "login");
    return;
  }

  if (hash === "#/login" || hash === "#/signup") setHash("#/");

  const match = location.hash.match(/^#\/list\/([0-9a-f-]{36})$/i);
  if (match) {
    showList(match[1]);
    return;
  }
  if (location.hash !== "#/") setHash("#/");
  showLists();
}

// ---------- Auth ----------

function showAuth(mode) {
  const signup = mode === "signup";
  document.title = signup ? "Sign up · Ticklist" : "Log in · Ticklist";
  el.authForm.dataset.mode = mode;
  el.authTitle.textContent = signup ? "Create your account" : "Log in";
  el.authLede.textContent = signup
    ? "Make lists, tick things off, and pick up where you left off on any device."
    : "Welcome back. Your lists are waiting.";
  el.authSubmit.textContent = signup ? "Sign up" : "Log in";
  el.password.autocomplete = signup ? "new-password" : "current-password";
  el.passwordHint.hidden = !signup;
  el.authSwitch.replaceChildren(
    signup ? "Already have an account? " : "New here? ",
    h("a", { href: signup ? "#/login" : "#/signup" }, signup ? "Log in" : "Create an account"),
  );
  setAuthError("");
  showView("auth");
}

function setAuthError(message, field) {
  el.authError.textContent = message;
  el.email.setAttribute("aria-invalid", field === "email" || field === "both" ? "true" : "false");
  el.password.setAttribute("aria-invalid", field === "password" || field === "both" ? "true" : "false");
  if (field === "email" || field === "both") el.email.focus();
  else if (field === "password") el.password.focus();
}

function authErrorMessage(error) {
  const code = error?.code ?? "";
  const msg = (error?.message ?? "").toLowerCase();
  if (code === "invalid_credentials" || msg.includes("invalid login credentials")) {
    return "That email and password don't match an account. Check them and try again.";
  }
  if (code === "user_already_exists" || code === "email_exists" || msg.includes("already registered")) {
    return "An account with this email already exists. Log in instead.";
  }
  if (code === "email_not_confirmed") return "Please confirm your email first; check your inbox for the link.";
  if (code === "weak_password") return error.message;
  if (code === "email_address_invalid" || msg.includes("invalid format")) return "Enter a valid email address.";
  if (code.includes("rate_limit") || error?.status === 429) return "Too many attempts. Wait a minute, then try again.";
  return friendlyError(error, error?.message || "Something went wrong. Please try again.");
}

el.authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const mode = el.authForm.dataset.mode;
  const email = el.email.value.trim();
  const password = el.password.value;

  if (!email && !password) return setAuthError("Enter your email and password.", "both");
  if (!email) return setAuthError("Enter your email address.", "email");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setAuthError("Enter a valid email address, like name@example.com.", "email");
  if (!password) return setAuthError("Enter your password.", "password");
  if (mode === "signup" && password.length < 6) return setAuthError("Use a password of at least 6 characters.", "password");

  setAuthError("");
  el.authSubmit.disabled = true;
  el.authSubmit.textContent = mode === "signup" ? "Creating account…" : "Logging in…";

  try {
    if (mode === "signup") {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) return setAuthError(authErrorMessage(error), error.code === "weak_password" ? "password" : "email");
      // With email confirmation on, Supabase hides duplicates by returning a user with no identities.
      if (data.user && data.user.identities?.length === 0) {
        return setAuthError("An account with this email already exists. Log in instead.", "email");
      }
      if (!data.session) {
        return setAuthError("Almost there: check your inbox to confirm your email, then log in.");
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) return setAuthError(authErrorMessage(error), "both");
    }
    el.password.value = "";
    // onAuthStateChange takes it from here.
  } catch (error) {
    setAuthError(friendlyError(error));
  } finally {
    el.authSubmit.disabled = false;
    el.authSubmit.textContent = mode === "signup" ? "Sign up" : "Log in";
  }
});

el.logoutBtn.addEventListener("click", async () => {
  el.logoutBtn.disabled = true;
  const { error } = await supabase.auth.signOut();
  el.logoutBtn.disabled = false;
  if (error) {
    // Even if the server call failed, clear the local session.
    await supabase.auth.signOut({ scope: "local" });
  }
});

// ---------- All lists ----------

async function showLists() {
  const token = navToken;
  document.title = "Your lists · Ticklist";
  state.list = null;
  state.renamingListId = null;
  el.listsError.textContent = "";
  showView("lists");
  if (!state.lists.length) el.lists.replaceChildren(h("li", { class: "muted" }, "Loading…"));

  const { data, error } = await supabase
    .from("lists")
    .select("id, name, created_at, items(done)")
    .order("created_at", { ascending: true });
  if (token !== navToken) return;
  if (error) {
    el.lists.replaceChildren();
    el.listsError.textContent = friendlyError(error, "Couldn't load your lists. Refresh to try again.");
    return;
  }
  state.lists = data;
  renderLists();
}

function renderLists() {
  el.listsEmpty.hidden = state.lists.length > 0;
  el.lists.replaceChildren(...state.lists.map(listRow));
}

function listRow(list) {
  if (state.renamingListId === list.id) {
    return h("li", {}, renameForm({
      label: "List name",
      value: list.name,
      maxLength: 100,
      onSave: async (name) => {
        if (await renameList(list.id, name)) {
          renderLists();
          focusKey(`list-${list.id}`);
        }
      },
      onCancel: () => { state.renamingListId = null; renderLists(); },
    }));
  }
  return h("li", {},
    h("div", { class: "row-main" },
      h("a", { class: "list-link", href: `#/list/${list.id}`, dataset: { focusKey: `list-${list.id}` } },
        h("span", { class: "list-name" }, list.name),
        h("span", { class: "badge" }, openCountText(list.items ?? [])),
      ),
    ),
    h("div", { class: "row-actions" },
      h("button", {
        type: "button",
        class: "btn btn-quiet btn-small",
        "aria-label": `Rename ${list.name}`,
        onclick: () => { state.renamingListId = list.id; renderLists(); },
      }, "Rename"),
      h("button", {
        type: "button",
        class: "btn btn-quiet btn-small btn-danger-text",
        "aria-label": `Delete ${list.name}`,
        onclick: () => deleteList(list),
      }, "Delete"),
    ),
  );
}

// Reusable inline "edit a name" form for lists and items.
function renameForm({ label, value, maxLength, onSave, onCancel }) {
  const input = h("input", { type: "text", value, maxLength, autocomplete: "off", "aria-label": label });
  const form = h("form", {
    class: "inline-edit",
    novalidate: true,
    onsubmit: async (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) {
        input.setAttribute("aria-invalid", "true");
        toast(`${label} can't be empty.`);
        input.focus();
        return;
      }
      if (text === value) return onCancel();
      save.disabled = true;
      await onSave(text);
      save.disabled = false;
    },
    onkeydown: (event) => {
      if (event.key === "Escape") { event.preventDefault(); onCancel(); }
    },
  });
  const save = h("button", { type: "submit", class: "btn btn-primary btn-small" }, "Save");
  form.append(input, save, h("button", { type: "button", class: "btn btn-quiet btn-small", onclick: onCancel }, "Cancel"));
  queueMicrotask(() => { input.focus(); input.select(); });
  return form;
}

el.newListForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = el.newListInput.value.trim();
  if (!name) {
    el.listsError.textContent = "Give your list a name.";
    el.newListInput.focus();
    return;
  }
  el.listsError.textContent = "";
  const button = el.newListForm.querySelector("button");
  button.disabled = true;
  const { data, error } = await supabase.from("lists").insert({ name }).select("id, name, created_at").single();
  button.disabled = false;
  if (error) {
    el.listsError.textContent = friendlyError(error, "Couldn't create the list. Please try again.");
    return;
  }
  el.newListInput.value = "";
  state.lists.push({ ...data, items: [] });
  // Jump straight into the new list, ready for its first item.
  location.hash = `#/list/${data.id}`;
});

async function renameList(id, name) {
  const { error } = await supabase.from("lists").update({ name }).eq("id", id);
  if (error) {
    toast(friendlyError(error, "Couldn't rename the list. Please try again."));
    return false;
  }
  const list = state.lists.find((l) => l.id === id);
  if (list) list.name = name;
  if (state.list?.id === id) state.list.name = name;
  state.renamingListId = null;
  return true;
}

async function deleteList(list) {
  const count = list.items?.length ?? state.items.length;
  const ok = await confirmAction({
    title: `Delete "${list.name}"?`,
    message: count
      ? `This deletes the list and its ${plural(count, "item")}. You can't undo this.`
      : "This deletes the list. You can't undo this.",
    okLabel: "Delete list",
  });
  if (!ok) return;

  const { error } = await supabase.from("lists").delete().eq("id", list.id);
  if (error) {
    toast(friendlyError(error, "Couldn't delete the list. Please try again."));
    return;
  }
  state.lists = state.lists.filter((l) => l.id !== list.id);
  toast(`Deleted "${list.name}".`);
  if (location.hash === "#/") renderLists();
  else location.hash = "#/";
}

// ---------- One list ----------

async function showList(id) {
  const token = navToken;
  state.editingItemId = null;
  state.filter = "all";
  el.itemsError.textContent = "";
  showView("list");

  const known = state.lists.find((l) => l.id === id);
  if (state.list?.id !== id) {
    state.list = known ? { id, name: known.name } : null;
    state.items = [];
  }
  state.itemsLoaded = false;
  el.listMissing.hidden = true;
  el.listBody.hidden = false;
  renderListHead();
  el.items.replaceChildren(h("li", { class: "muted" }, "Loading…"));
  el.itemsEmpty.hidden = true;

  const [listRes, itemsRes] = await Promise.all([
    supabase.from("lists").select("id, name").eq("id", id).maybeSingle(),
    supabase.from("items").select("id, text, done, created_at").eq("list_id", id).order("created_at", { ascending: true }),
  ]);
  if (token !== navToken) return;

  if (listRes.error || itemsRes.error) {
    el.items.replaceChildren();
    el.itemsError.textContent = friendlyError(listRes.error || itemsRes.error, "Couldn't load this list. Refresh to try again.");
    return;
  }
  // Row Level Security returns nothing for lists you don't own, so this
  // covers deleted lists and other people's list ids alike.
  if (!listRes.data) {
    document.title = "List not found · Ticklist";
    el.listMissing.hidden = false;
    el.listBody.hidden = true;
    return;
  }

  state.list = listRes.data;
  state.items = itemsRes.data;
  state.itemsLoaded = true;
  renderListHead();
  renderItems();
}

function renderListHead() {
  const renaming = state.list && state.renamingListId === state.list.id;
  el.listTitle.textContent = state.list?.name ?? "…";
  document.title = `${state.list?.name ?? "List"} · Ticklist`;
  el.listTitle.hidden = renaming;
  el.listActions.hidden = renaming || !state.list;
  el.renameListForm.hidden = !renaming;
  el.openCount.textContent = !state.list ? ""
    : !state.itemsLoaded ? "…"
    : `${openCountText(state.items)} · ${plural(state.items.length, "item")} in total`;
  for (const button of el.filters) button.setAttribute("aria-pressed", String(button.dataset.filter === state.filter));
}

function sortedItems() {
  // Open items first, done items sink to the bottom. state.items is already
  // oldest first (server order, then appended), and sort() is stable, so that
  // order is kept within each group.
  return [...state.items].sort((a, b) => a.done - b.done);
}

function renderItems() {
  const visible = sortedItems().filter((item) =>
    state.filter === "all" ? true : state.filter === "open" ? !item.done : item.done,
  );
  el.items.replaceChildren(...visible.map(itemRow));

  const doneCount = state.items.filter((i) => i.done).length;
  el.clearDoneBtn.hidden = doneCount === 0;
  el.clearDoneBtn.textContent = `Clear completed (${doneCount})`;

  el.itemsEmpty.hidden = visible.length > 0;
  el.itemsEmpty.textContent =
    state.items.length === 0 ? "Nothing here yet. Add your first item above."
    : state.filter === "open" ? "Nothing left to do. Nice work."
    : state.filter === "done" ? "No finished items yet."
    : "";
  renderListHead();
}

function itemRow(item) {
  if (state.editingItemId === item.id) {
    return h("li", {}, renameForm({
      label: "Item text",
      value: item.text,
      maxLength: 500,
      onSave: (text) => editItem(item.id, text),
      onCancel: () => { state.editingItemId = null; renderItems(); focusKey(`edit-${item.id}`); },
    }));
  }
  return h("li", { class: item.done ? "is-done" : "" },
    h("label", { class: "item-check" },
      h("input", {
        type: "checkbox",
        checked: item.done,
        "aria-label": `${item.done ? "Mark as not done" : "Mark as done"}: ${item.text}`,
        dataset: { focusKey: `check-${item.id}` },
        onchange: () => toggleItem(item.id),
      }),
    ),
    h("span", { class: "row-main item-text" }, item.text),
    h("div", { class: "row-actions" },
      h("button", {
        type: "button",
        class: "btn btn-quiet btn-small",
        "aria-label": `Edit ${item.text}`,
        dataset: { focusKey: `edit-${item.id}` },
        onclick: () => { state.editingItemId = item.id; renderItems(); },
      }, "Edit"),
      h("button", {
        type: "button",
        class: "btn btn-quiet btn-small btn-danger-text",
        "aria-label": `Delete ${item.text}`,
        onclick: () => deleteItem(item.id),
      }, "Delete"),
    ),
  );
}

function focusKey(key) {
  document.querySelector(`[data-focus-key="${CSS.escape(key)}"]`)?.focus();
}

// Keeps the counts on the "all lists" page in step without a refetch.
function syncListSummary() {
  const summary = state.lists.find((l) => l.id === state.list?.id);
  if (summary) summary.items = state.items.map(({ done }) => ({ done }));
}

el.newItemForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = el.newItemInput.value.trim();
  if (!text) {
    el.itemsError.textContent = "Type something to add.";
    el.newItemInput.focus();
    return;
  }
  el.itemsError.textContent = "";
  const button = el.newItemForm.querySelector("button");
  button.disabled = true;
  const { data, error } = await supabase
    .from("items")
    .insert({ list_id: state.list.id, text })
    .select("id, text, done, created_at")
    .single();
  button.disabled = false;
  if (error) {
    el.itemsError.textContent = friendlyError(error, "Couldn't add the item. Please try again.");
    return;
  }
  el.newItemInput.value = "";
  el.newItemInput.focus();
  state.items.push(data);
  if (state.filter === "done") state.filter = "all";
  syncListSummary();
  renderItems();
});

async function toggleItem(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;
  // Update the screen straight away, then undo if the server says no.
  item.done = !item.done;
  syncListSummary();
  rerenderKeepingFocus(renderItems);
  const { error } = await supabase.from("items").update({ done: item.done }).eq("id", id);
  if (error) {
    item.done = !item.done;
    syncListSummary();
    rerenderKeepingFocus(renderItems);
    toast(friendlyError(error, "Couldn't update the item. Please try again."));
  }
}

async function editItem(id, text) {
  const { error } = await supabase.from("items").update({ text }).eq("id", id);
  if (error) {
    toast(friendlyError(error, "Couldn't save the item. Please try again."));
    return;
  }
  const item = state.items.find((i) => i.id === id);
  if (item) item.text = text;
  state.editingItemId = null;
  renderItems();
  focusKey(`edit-${id}`);
}

async function deleteItem(id) {
  const index = state.items.findIndex((i) => i.id === id);
  if (index === -1) return;
  const [removed] = state.items.splice(index, 1);
  syncListSummary();
  renderItems();
  el.newItemInput.focus();
  const { error } = await supabase.from("items").delete().eq("id", id);
  if (error) {
    state.items.splice(index, 0, removed);
    syncListSummary();
    renderItems();
    toast(friendlyError(error, "Couldn't delete the item. Please try again."));
    return;
  }
  toast(`Deleted "${removed.text}".`);
}

el.clearDoneBtn.addEventListener("click", async () => {
  const done = state.items.filter((i) => i.done);
  const ok = await confirmAction({
    title: "Clear completed items?",
    message: `This deletes ${plural(done.length, "finished item")} from "${state.list.name}". You can't undo this.`,
    okLabel: "Clear",
  });
  if (!ok) return;
  const { error } = await supabase.from("items").delete().eq("list_id", state.list.id).eq("done", true);
  if (error) {
    toast(friendlyError(error, "Couldn't clear completed items. Please try again."));
    return;
  }
  state.items = state.items.filter((i) => !i.done);
  syncListSummary();
  renderItems();
  el.newItemInput.focus();
});

// Clear a form's error as soon as the person starts fixing it.
el.newItemInput.addEventListener("input", () => { el.itemsError.textContent = ""; });
el.newListInput.addEventListener("input", () => { el.listsError.textContent = ""; });
for (const input of [el.email, el.password]) {
  input.addEventListener("input", () => input.setAttribute("aria-invalid", "false"));
}

for (const button of el.filters) {
  button.addEventListener("click", () => {
    state.filter = button.dataset.filter;
    renderItems();
  });
}

el.renameListBtn.addEventListener("click", () => {
  state.renamingListId = state.list.id;
  el.renameListInput.value = state.list.name;
  el.renameListInput.removeAttribute("aria-invalid");
  renderListHead();
  el.renameListInput.focus();
  el.renameListInput.select();
});

function cancelListRename() {
  state.renamingListId = null;
  renderListHead();
  el.renameListBtn.focus();
}

el.renameListForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = el.renameListInput.value.trim();
  if (!name) {
    el.renameListInput.setAttribute("aria-invalid", "true");
    toast("List name can't be empty.");
    el.renameListInput.focus();
    return;
  }
  if (name === state.list.name) return cancelListRename();
  if (await renameList(state.list.id, name)) cancelListRename();
});
el.renameListForm.addEventListener("keydown", (event) => {
  if (event.key === "Escape") { event.preventDefault(); cancelListRename(); }
});
el.renameListForm.querySelector('[data-action="cancel-rename"]').addEventListener("click", cancelListRename);

el.deleteListBtn.addEventListener("click", () => {
  const summary = state.lists.find((l) => l.id === state.list.id);
  deleteList({ ...state.list, items: summary?.items ?? state.items });
});

// ---------- Start ----------

window.addEventListener("hashchange", () => {
  route();
  el.main.focus({ preventScroll: true });
});

supabase.auth.onAuthStateChange((event, session) => {
  const wasSignedIn = Boolean(state.session);
  state.session = session;
  if (!session) {
    state.lists = [];
    state.list = null;
    state.items = [];
  }
  // Only re-route when someone signs in or out (or the session expires),
  // not on routine token refreshes. setTimeout avoids calling Supabase
  // from inside its own auth callback.
  if (wasSignedIn !== Boolean(session)) {
    setTimeout(() => {
      if (session && (location.hash === "#/login" || location.hash === "#/signup")) setHash("#/");
      route();
    }, 0);
  }
});

const { data: { session } } = await supabase.auth.getSession();
state.session = session;
route();
