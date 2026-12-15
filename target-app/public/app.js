const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const $ = (id) => document.getElementById(id);

let selectedId = null;

async function api(path, options) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.errors?.join("; ") ?? body.error ?? "Request failed");
  return body;
}

function cell(text, className) {
  const td = document.createElement("td");
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

function label(line) {
  return line.replaceAll("_", " ");
}

async function loadSubmissions() {
  const submissions = await api("/api/submissions");
  const tbody = $("submission-rows");
  tbody.replaceChildren();
  for (const s of submissions) {
    const tr = document.createElement("tr");
    tr.setAttribute("data-testid", `submission-row-${s.id}`);
    tr.append(
      cell(s.id),
      cell(s.company_name),
      cell(label(s.line_of_business)),
      cell(s.effective_date),
      cell(s.expiration_date),
      cell(usd.format(s.limit_amount), "num"),
      cell(s.status),
    );
    tr.addEventListener("click", () => showDetail(s, tr));
    tbody.append(tr);
  }
}

function showDetail(s, row) {
  selectedId = s.id;
  document.querySelectorAll("tr.selected").forEach((r) => r.classList.remove("selected"));
  row.classList.add("selected");
  const fields = [
    ["Submission", `#${s.id}`],
    ["Insured", `${s.company_name} (${s.state})`],
    ["Line", label(s.line_of_business)],
    ["Term", `${s.effective_date} to ${s.expiration_date}`],
    ["Limit", usd.format(s.limit_amount)],
    ["Deductible", usd.format(s.deductible)],
  ];
  const dl = $("detail");
  dl.replaceChildren();
  for (const [k, v] of fields) {
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = v;
    dl.append(dt, dd);
  }
  $("quote-result").hidden = true;
  $("detail-panel").hidden = false;
}

$("quote-button").addEventListener("click", async () => {
  const quote = await api(`/api/submissions/${selectedId}/quote`, { method: "POST" });
  const table = $("quote-lines");
  table.replaceChildren();
  for (const line of quote.breakdown) {
    const tr = document.createElement("tr");
    tr.append(cell(line.label), cell(usd.format(line.amount), "num"));
    table.append(tr);
  }
  $("quote-total").textContent = usd.format(quote.total_premium);
  $("quote-result").hidden = false;
});

$("new-submission").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const result = $("new-result");
  result.className = "";
  try {
    const created = await api("/api/submissions", {
      method: "POST",
      body: JSON.stringify({
        insuredId: Number(form.get("insuredId")),
        lineOfBusiness: form.get("lineOfBusiness"),
        effectiveDate: form.get("effectiveDate"),
        limitAmount: Number(form.get("limitAmount")),
        deductible: Number(form.get("deductible")),
      }),
    });
    result.textContent = `Created submission #${created.id}. Expiration date: ${created.expiration_date}`;
    await loadSubmissions();
  } catch (err) {
    result.className = "error";
    result.textContent = err.message;
  }
});

loadSubmissions();
