// Browser code. It never sees an API key: every request goes to /api/*,
// which the dev server forwards to proxy.js.
const API = "/api";

const $ = (id) => document.getElementById(id);
let liveSource = null;

const short = (id) => (id ? `${id.slice(0, 4)}…${id.slice(-4)}` : "—");
const assetLabel = (asset) => {
  if (!asset) return "—";
  if (typeof asset === "string") return asset;
  if (asset.type === "native" || (asset.code === "XLM" && !asset.issuer)) return "XLM";
  return asset.issuer ? `${asset.code} (${short(asset.issuer)})` : asset.code;
};

function cell(text, className) {
  const td = document.createElement("td");
  td.textContent = text ?? "—";
  if (className) td.className = className;
  return td;
}

function row(cells) {
  const tr = document.createElement("tr");
  for (const c of cells) tr.appendChild(c);
  return tr;
}

function paymentRow(p) {
  return row([
    cell(p.timestamp || p.createdAt || p.created_at ? new Date(p.timestamp || p.createdAt || p.created_at).toLocaleString() : "—"),
    cell(p.type),
    cell(`${p.amount ?? "—"} ${assetLabel(p.asset)}`, "num"),
    cell(short(p.from)),
    cell(short(p.to)),
  ]);
}

async function getJson(path) {
  const res = await fetch(`${API}${path}`, { headers: { Accept: "application/json" } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    const err = body.error || {};
    throw new Error(`${err.type || res.status}: ${err.message || res.statusText}`);
  }
  return body.data;
}

function renderBalances(data) {
  const tbody = $("balances");
  tbody.replaceChildren();
  if (data?.xlm) tbody.appendChild(row([cell("XLM"), cell(data.xlm.balance, "num")]));
  for (const a of data?.assets || []) {
    tbody.appendChild(row([cell(assetLabel(a.asset)), cell(a.balance, "num")]));
  }
  if (!tbody.children.length) tbody.appendChild(row([cell("No balances", "muted"), cell("")]));
}

function renderPayments(data) {
  const list = Array.isArray(data) ? data : data?.records || data?.payments || [];
  const tbody = $("payments");
  tbody.replaceChildren(...list.map(paymentRow));
  if (!list.length) tbody.appendChild(row([cell("No payments yet", "muted")]));
}

function startLiveFeed(accountId) {
  if (liveSource) liveSource.close();
  $("live").replaceChildren();
  $("status").textContent = "connecting…";
  // EventSource sends cookies only with withCredentials; the proxy strips them anyway.
  liveSource = new EventSource(`${API}/stream/payments/${accountId}?cursor=now`);
  liveSource.addEventListener("connected", () => ($("status").textContent = "connected"));
  liveSource.addEventListener("payment", (event) => {
    const payment = JSON.parse(event.data);
    $("live").prepend(paymentRow(payment));
  });
  liveSource.onerror = () => ($("status").textContent = "reconnecting…");
}

$("account-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const accountId = $("account").value.trim();
  $("error").textContent = "";
  try {
    const [balances, payments] = await Promise.all([
      getJson(`/account/${accountId}/balances`),
      getJson(`/account/${accountId}/payments?limit=10`),
    ]);
    renderBalances(balances);
    renderPayments(payments);
    startLiveFeed(accountId);
  } catch (err) {
    $("error").textContent = err.message;
  }
});
