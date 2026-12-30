let currentSession = null;
let pollTimer = null;
let countdownInterval = null;
let suggestionsData = { tenants: [], menus: {}, prices: {}, prices_by_vendor: {} };
let lastSavedOrder = null;
let draftOrderItems = [];

async function initApp() {
    setupQuickNames();
    setupModalHandlers();
    setupQuickReopenEventListeners();
    await fetchActiveSession();
    setupFormEventListeners();
    handleUrlPrefill();
}

function handleUrlPrefill() {
    const urlParams = new URLSearchParams(window.location.search);
    const vendorParam = urlParams.get('vendor');
    const itemParam = urlParams.get('item');

    if (vendorParam || itemParam) {
        if (currentSession && currentSession.status === "OPEN") {
            const openBtn = document.getElementById("btn-open-order-modal");
            if (openBtn) {
                openBtn.click();
            }
            if (vendorParam) {
                const tenantInput = document.getElementById("input-tenant");
                if (tenantInput) {
                    tenantInput.value = vendorParam;
                    tenantInput.dispatchEvent(new Event("input"));
                }
            }
            if (itemParam) {
                const menuInput = document.getElementById("input-menu");
                if (menuInput) {
                    menuInput.value = itemParam;
                    menuInput.dispatchEvent(new Event("input"));
                }
            }
        }
    }
}

function parseUtcDate(dateStr) {
    if (!dateStr) return null;
    if (!dateStr.endsWith("Z") && !dateStr.includes("+")) {
        dateStr += "Z";
    }
    return new Date(dateStr);
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function isEarlyOrderWindow(session) {
    if (!session || session.status !== "OPEN" || !session.created_at) return false;
    const created = parseUtcDate(session.created_at);
    if (!created) return false;
    const createdWib = new Date(created.getTime() + WIB_OFFSET_MS);
    const nowWib = new Date(Date.now() + WIB_OFFSET_MS);
    return createdWib.getUTCHours() < 10
        && nowWib.getUTCHours() < 10
        && createdWib.toISOString().slice(0, 10) === nowWib.toISOString().slice(0, 10);
}

function getSavedUsername() {
    return localStorage.getItem("titip_makan_username") || "";
}

function saveUsername(name) {
    if (name) {
        localStorage.setItem("titip_makan_username", name);
    }
}

async function fetchActiveSession() {
    try {
        const resp = await fetch("/api/v1/sessions/latest");
        const data = await resp.json();

        if (!data) {
            document.getElementById("session-banner").classList.add("hidden");
            document.getElementById("orders-section").classList.add("hidden");
            document.getElementById("no-session-alert").classList.remove("hidden");
            const mobileBar = document.getElementById("mobile-bottom-bar");
            if (mobileBar) mobileBar.classList.add("hidden");
            return;
        }

        currentSession = data;
        const earlyActive = isEarlyOrderWindow(data);
        const earlyOrderBadge = document.getElementById("early-order-badge");
        const earlyOrderNote = document.getElementById("early-order-note");
        if (earlyOrderBadge) earlyOrderBadge.classList.toggle("hidden", !earlyActive);
        if (earlyOrderNote) earlyOrderNote.classList.toggle("hidden", !earlyActive);

        document.getElementById("no-session-alert").classList.add("hidden");
        document.getElementById("session-banner").classList.remove("hidden");
        document.getElementById("orders-section").classList.remove("hidden");
        const mobileBar = document.getElementById("mobile-bottom-bar");
        if (mobileBar) mobileBar.classList.remove("hidden");

        document.getElementById("session-title").innerText = data.title;
        const phoneInfo = data.coordinator_phone ? ` (${data.coordinator_phone})` : "";
        document.getElementById("session-coordinator").innerText = `Koordinator: ${data.coordinator_name}${phoneInfo}`;
        document.getElementById("session-vendors").innerText = `Saran Tenant: ${data.vendor_options ? data.vendor_options.join(", ") : "-"}`;
        document.getElementById("payment-info-text").innerText = data.payment_info || "Belum ada detail pembayaran.";

        const statusBadge = document.getElementById("session-status-badge");
        const openModalBtn = document.getElementById("btn-open-order-modal");
        const mobileOpenModalBtn = document.getElementById("btn-mobile-open-order-modal");
        const reopenQuickCard = document.getElementById("reopen-quick-card");

        if (data.status === "CLOSED") {
            if (reopenQuickCard) reopenQuickCard.classList.remove("hidden");
            statusBadge.className = "px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700";
            statusBadge.innerText = "SESI DITUTUP";
            if (openModalBtn) {
                openModalBtn.disabled = true;
                openModalBtn.innerHTML = "<span>🔒</span> Ditutup";
                openModalBtn.className = "hidden sm:flex px-4 py-2 bg-slate-300 text-slate-500 font-bold text-xs sm:text-sm rounded-xl cursor-not-allowed items-center justify-center gap-1.5";
            }
            if (mobileOpenModalBtn) {
                mobileOpenModalBtn.disabled = true;
                mobileOpenModalBtn.innerHTML = "<span>🔒</span> Pemesanan Ditutup";
                mobileOpenModalBtn.className = "flex-1 max-w-[240px] py-2.5 px-4 bg-slate-300 text-slate-500 font-bold text-xs rounded-xl cursor-not-allowed flex items-center justify-center gap-1.5";
            }
            document.getElementById("countdown-timer").innerText = "DITUTUP";
        } else {
            if (reopenQuickCard) reopenQuickCard.classList.add("hidden");
            statusBadge.className = "px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700";
            statusBadge.innerText = "MEMBUAT PESANAN";
            if (openModalBtn) {
                openModalBtn.disabled = false;
                openModalBtn.innerHTML = "<span>➕</span> Tambah Pesanan";
                openModalBtn.className = "hidden sm:flex px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-bold text-xs sm:text-sm rounded-xl transition shadow-md items-center justify-center gap-1.5";
            }
            if (mobileOpenModalBtn) {
                mobileOpenModalBtn.disabled = false;
                mobileOpenModalBtn.innerHTML = '<span class="text-base leading-none">➕</span> Tambah Pesanan';
                mobileOpenModalBtn.className = "flex-1 max-w-[240px] py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-extrabold text-sm rounded-xl transition shadow-lg flex items-center justify-center gap-2";
            }
            startCountdown(data.cutoff_at);
        }

        await fetchSuggestions();
        await loadOrders();

        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(async () => {
            await loadOrders();
            await fetchSuggestions();
        }, 5000);

    } catch (err) {
        console.error("Gagal memuat sesi:", err);
    }
}

async function fetchSuggestions() {
    if (!currentSession) return;
    try {
        const resp = await fetch(`/api/v1/sessions/${currentSession.id}/suggestions`);
        if (resp.ok) {
            suggestionsData = await resp.json();
            renderTenantDatalist(suggestionsData.tenants);
            updateMenuDatalist();
        }
    } catch (err) {
        console.error("Gagal memuat saran tenant & menu:", err);
    }
}

function renderTenantDatalist(tenants) {
    const datalist = document.getElementById("datalist-tenants");
    if (!datalist) return;
    datalist.innerHTML = "";
    (tenants || []).forEach(t => {
        const opt = document.createElement("option");
        opt.value = t;
        datalist.appendChild(opt);
    });
}

function formatRupiahLabel(amount) {
    if (!amount) return "";
    return "Rp " + amount.toLocaleString("id-ID");
}

// Harga hanya unambiguous per tenant: "Nasi Ayam Bakar" 22k di Babun, 23k di Padang,
// 20k di Dapoer Bumbu. Prioritaskan peta per-tenant, baru fallback ke peta datar.
function getKnownPrice(vendor, item) {
    if (!item) return undefined;
    const vendorPrices = suggestionsData.prices_by_vendor || {};
    if (vendor && vendorPrices[vendor] && vendorPrices[vendor][item] !== undefined) {
        return vendorPrices[vendor][item];
    }
    return suggestionsData.prices ? suggestionsData.prices[item] : undefined;
}

function updateMenuDatalist() {
    const selectedTenant = document.getElementById("input-tenant").value.trim();
    const menuDatalist = document.getElementById("datalist-menus");
    if (!menuDatalist) return;
    menuDatalist.innerHTML = "";

    const addOption = (m) => {
        const opt = document.createElement("option");
        opt.value = m;
        const price = getKnownPrice(selectedTenant, m);
        if (price) {
            opt.label = formatRupiahLabel(price);
        }
        menuDatalist.appendChild(opt);
    };

    if (selectedTenant && suggestionsData.menus && suggestionsData.menus[selectedTenant]) {
        suggestionsData.menus[selectedTenant].forEach(m => addOption(m));
    } else {
        const allMenus = new Set();
        Object.values(suggestionsData.menus || {}).forEach(arr => {
            arr.forEach(m => allMenus.add(m));
        });
        Array.from(allMenus).sort().forEach(m => addOption(m));
    }
}

function handleMenuInput() {
    const menuInput = document.getElementById("input-menu");
    const tenantInput = document.getElementById("input-tenant");
    const priceInput = document.getElementById("input-price");
    if (!menuInput) return;

    const val = menuInput.value.trim();
    if (!val) return;

    let resolvedTenant = tenantInput ? tenantInput.value.trim() : "";

    // 1. Auto-fill tenant if empty and menu belongs to a known tenant (exact match or prefixed with tenant name)
    if (tenantInput && !resolvedTenant && suggestionsData.menus) {
        for (const [t, menus] of Object.entries(suggestionsData.menus)) {
            if (menus.includes(val) || (val.toLowerCase().startsWith(t.toLowerCase() + " ") && menus.includes(val.substring(t.length + 1).trim()))) {
                tenantInput.value = t;
                resolvedTenant = t;
                updateMenuDatalist();
                break;
            }
        }
    }

    // 2. Auto-fill price if known (tenant-scoped first, so colliding dish names keep their own price)
    if (priceInput) {
        const price = getKnownPrice(resolvedTenant, val);
        if (price !== undefined) {
            priceInput.value = price;
        }
    }
}

function syncPriceWithTenant() {
    const tenant = document.getElementById("input-tenant");
    const menu = document.getElementById("input-menu");
    const priceInput = document.getElementById("input-price");
    if (!tenant || !menu || !priceInput) return;

    const price = getKnownPrice(tenant.value.trim(), menu.value.trim());
    if (price !== undefined) {
        priceInput.value = price;
    }
}

async function loadOrders() {
    if (!currentSession) return;
    try {
        const resp = await fetch(`/api/v1/sessions/${currentSession.id}/orders`);
        const orders = await resp.json();
        renderOrders(orders);
    } catch (err) {
        console.error("Gagal memuat pesanan:", err);
    }
}

function renderOrders(orders) {
    const countBadge = document.getElementById("orders-count-badge");
    const mobileSummary = document.getElementById("mobile-bar-summary");
    const summaryOrders = document.getElementById("summary-orders-text");
    const summaryAmount = document.getElementById("summary-amount-text");

    const countText = `${orders.length} Pesanan`;
    countBadge.innerText = countText;
    if (mobileSummary) mobileSummary.innerText = countText;
    summaryOrders.innerText = `Total: ${orders.length} porsi`;

    let totalAmount = 0;
    orders.forEach(o => totalAmount += (o.price || 0));
    summaryAmount.innerText = `Total Tagihan: Rp ${totalAmount.toLocaleString("id-ID")}`;

    renderDesktopTable(orders);
    renderMobileCards(orders);
}

function renderDesktopTable(orders) {
    const tbody = document.getElementById("orders-table-body");
    if (!tbody) return;

    if (!orders || orders.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8" class="text-center py-12 text-slate-400">
                    <p class="text-2xl mb-1">🍜</p>
                    <p class="font-semibold text-slate-600">Belum ada pesanan masuk.</p>
                    <p class="text-xs text-slate-400 mt-0.5">Klik tombol <strong>"Tambah Pesanan"</strong> di atas untuk memulai!</p>
                </td>
            </tr>
        `;
        return;
    }

    const currentUsername = getSavedUsername().toLowerCase();
    const isSessionOpen = currentSession && currentSession.status === "OPEN";

    tbody.innerHTML = "";
    orders.forEach((o, index) => {
        const tr = document.createElement("tr");
        const isMyOrder = currentUsername && o.user_name.toLowerCase() === currentUsername;
        
        tr.className = `hover:bg-slate-50 transition ${isMyOrder ? 'bg-indigo-50/40 border-l-4 border-l-indigo-600' : ''}`;
        if (lastSavedOrder && lastSavedOrder.id === o.id) {
            tr.classList.add("bg-emerald-50", "animate-pulse");
        }

        const paymentStatus = o.payment_status || (o.is_paid ? "PAID" : "UNPAID");
        let paymentBadge = "";
        let claimPaidBtn = "";
        let editBtn = "";
        let cancelBtn = "";

        if (paymentStatus === "PAID" || o.is_paid) {
            paymentBadge = '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-[10px]">✅ Lunas</span>';
        } else if (paymentStatus === "PENDING_CONFIRMATION") {
            paymentBadge = '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px] animate-pulse">🟡 Menunggu Konfirmasi</span>';
        } else {
            paymentBadge = '<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold text-[10px]">⏳ Belum</span>';
            claimPaidBtn = `<button onclick="window.claimPaid(${o.id})" class="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg text-[11px] font-bold transition flex items-center gap-1" title="Tandai sudah transfer/bayar">💳 Sudah Bayar</button>`;
        }

        const priceDisplay = o.price > 0
            ? `<span class="font-semibold text-slate-900">Rp ${o.price.toLocaleString("id-ID")}</span>`
            : `<span class="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold">⏳ Belum di-set</span>`;

        const notesText = o.notes ? `<span class="text-[11px] text-slate-500 italic">"${o.notes}"</span>` : '-';
        const myBadge = isMyOrder ? `<span class="ml-1 px-1.5 py-0.2 bg-indigo-600 text-white rounded text-[9px] font-bold">Kamu</span>` : "";

        const notifyBtn = `<button onclick="window.notifySpecificOrder('${escapeHtml(o.user_name)}', '${escapeHtml(o.vendor)}', '${escapeHtml(o.item_name)}', '${escapeHtml(o.notes || "")}')" class="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-[11px] font-semibold transition border border-emerald-200" title="Kirim Notif WA">📲 WA</button>`;

        if (paymentStatus === "UNPAID" && isSessionOpen && (isMyOrder || !currentUsername)) {
            editBtn = `<button onclick="window.openEditOrderModal(${o.id}, '${escapeHtml(o.user_name)}', '${escapeHtml(o.vendor)}', '${escapeHtml(o.item_name)}', '${escapeHtml(o.notes || "")}', ${o.price || 0})" class="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[11px] font-semibold transition ml-1" title="Edit Pesanan">✏️ Edit</button>`;
            cancelBtn = `<button onclick="window.cancelMyOrder(${o.id}, '${escapeHtml(o.user_name)}')" class="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-[11px] font-semibold transition border border-rose-200 ml-1" title="Batalkan pesanan">✕</button>`;
        }

        tr.innerHTML = `
            <td class="py-3 px-3.5 text-center font-bold text-slate-500">${index + 1}</td>
            <td class="py-3 px-3.5 font-bold text-slate-800">${o.user_name} ${myBadge}</td>
            <td class="py-3 px-3.5 font-semibold text-indigo-700">${o.vendor}</td>
            <td class="py-3 px-3.5 font-medium text-slate-800">${o.item_name}</td>
            <td class="py-3 px-3.5 text-slate-600">${notesText}</td>
            <td class="py-3 px-3.5">${priceDisplay}</td>
            <td class="py-3 px-3.5 text-center">${paymentBadge}</td>
            <td class="py-3 px-3.5 text-right whitespace-nowrap space-x-1">${claimPaidBtn}${notifyBtn}${editBtn}${cancelBtn}</td>
        `;
        tbody.appendChild(tr);
    });
}

function renderMobileCards(orders) {
    const container = document.getElementById("orders-cards-container");
    if (!container) return;

    if (!orders || orders.length === 0) {
        container.innerHTML = `
            <div class="text-center py-10 text-slate-400 text-xs bg-white rounded-2xl border border-slate-200 p-6">
                <p class="text-3xl mb-1.5">🍜</p>
                <p class="font-bold text-slate-700 text-sm">Belum ada pesanan masuk</p>
                <p class="text-xs text-slate-400 mt-1">Gunakan tombol <strong>"Tambah Pesanan"</strong> di bawah untuk mulai menitip makan!</p>
            </div>
        `;
        return;
    }

    const currentUsername = getSavedUsername().toLowerCase();
    const isSessionOpen = currentSession && currentSession.status === "OPEN";

    container.innerHTML = "";
    orders.forEach((o, index) => {
        const isMyOrder = currentUsername && o.user_name.toLowerCase() === currentUsername;
        const card = document.createElement("div");
        card.className = `order-card-mobile p-3.5 rounded-2xl border bg-white shadow-sm flex flex-col justify-between gap-2.5 transition ${isMyOrder ? 'border-indigo-300 ring-1 ring-indigo-200 bg-indigo-50/20' : 'border-slate-200'}`;
        if (lastSavedOrder && lastSavedOrder.id === o.id) {
            card.classList.add("ring-2", "ring-emerald-400", "bg-emerald-50/40");
        }

        const paymentStatus = o.payment_status || (o.is_paid ? "PAID" : "UNPAID");
        let paymentBadge = "";
        let claimPaidBtn = "";
        let editBtn = "";
        let cancelBtn = "";

        if (paymentStatus === "PAID" || o.is_paid) {
            paymentBadge = '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-[10px]">✅ Lunas</span>';
        } else if (paymentStatus === "PENDING_CONFIRMATION") {
            paymentBadge = '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px] animate-pulse">🟡 Menunggu Konfirmasi</span>';
        } else {
            paymentBadge = '<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold text-[10px]">⏳ Belum</span>';
            claimPaidBtn = `<button onclick="window.claimPaid(${o.id})" class="py-1.5 px-2.5 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-xl text-xs font-bold transition border border-amber-300 flex items-center gap-1">💳 Sudah Bayar</button>`;
        }

        const priceDisplay = o.price > 0
            ? `<span class="font-extrabold text-slate-900 text-sm">Rp ${o.price.toLocaleString("id-ID")}</span>`
            : `<span class="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">⏳ Belum di-set</span>`;

        const notesText = o.notes ? `<p class="text-xs text-slate-500 italic mt-0.5 bg-slate-50 p-2 rounded-lg border border-slate-100">"${o.notes}"</p>` : "";
        const myBadge = isMyOrder ? `<span class="px-1.5 py-0.2 bg-indigo-600 text-white rounded text-[9px] font-bold uppercase tracking-wider">Kamu</span>` : "";

        if (paymentStatus === "UNPAID" && isSessionOpen && (isMyOrder || !currentUsername)) {
            editBtn = `<button onclick="window.openEditOrderModal(${o.id}, '${escapeHtml(o.user_name)}', '${escapeHtml(o.vendor)}', '${escapeHtml(o.item_name)}', '${escapeHtml(o.notes || "")}', ${o.price || 0})" class="py-1.5 px-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold transition border border-indigo-200 flex items-center gap-1">✏️ Edit</button>`;
            cancelBtn = `<button onclick="window.cancelMyOrder(${o.id}, '${escapeHtml(o.user_name)}')" class="py-1.5 px-2.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl text-xs font-bold transition border border-rose-200 flex items-center gap-1" title="Batalkan pesanan">✕ Batal</button>`;
        }

        const notifyBtn = `<button onclick="window.notifySpecificOrder('${escapeHtml(o.user_name)}', '${escapeHtml(o.vendor)}', '${escapeHtml(o.item_name)}', '${escapeHtml(o.notes || "")}')" class="py-1.5 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl text-xs font-bold transition border border-emerald-200 flex items-center gap-1"><span>📲</span> Notif WA</button>`;

        card.innerHTML = `
            <div class="flex items-start justify-between gap-2">
                <div class="flex items-center gap-2">
                    <span class="w-6 h-6 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center font-extrabold text-[11px] flex-shrink-0">
                        ${index + 1}
                    </span>
                    <div>
                        <span class="font-extrabold text-slate-800 text-sm">${o.user_name}</span>
                        ${myBadge}
                    </div>
                </div>
                <div class="flex items-center gap-1.5">
                    <span class="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100">${o.vendor}</span>
                    ${paymentBadge}
                </div>
            </div>

            <div class="pl-8">
                <h4 class="font-bold text-slate-900 text-sm leading-snug">${o.item_name}</h4>
                ${notesText}
            </div>

            <div class="pl-8 pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 mt-1">
                <div>
                    ${priceDisplay}
                </div>
                <div class="flex flex-wrap items-center gap-1.5">
                    ${claimPaidBtn}
                    ${notifyBtn}
                    ${editBtn}
                    ${cancelBtn}
                </div>
            </div>
        `;
        container.appendChild(card);
    });
}

function escapeHtml(str) {
    if (!str) return "";
    return str.replace(/'/g, "\\'");
}

function escapeHtmlText(value) {
    return String(value == null ? "" : value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function getCurrentItemDraft() {
    const tenant = document.getElementById("input-tenant").value.trim();
    const menu = document.getElementById("input-menu").value.trim();
    if (!tenant || !menu) return null;
    const notes = document.getElementById("input-notes").value.trim();
    const priceInput = document.getElementById("input-price").value.trim();
    const parsedPrice = priceInput ? parseInt(priceInput, 10) : 0;
    return {
        vendor: tenant,
        item_name: menu,
        variant: "",
        notes: notes,
        price: Number.isNaN(parsedPrice) || parsedPrice < 0 ? 0 : parsedPrice
    };
}

function updateSubmitButtonLabel() {
    const label = document.getElementById("btn-submit-order-label");
    if (!label) return;
    const editIdEl = document.getElementById("edit-order-id");
    if (editIdEl && editIdEl.value) {
        label.innerText = "Simpan Perubahan";
        return;
    }
    const current = getCurrentItemDraft();
    const totalCount = draftOrderItems.length + (current ? 1 : 0);
    const totalAmount = draftOrderItems.reduce((sum, item) => sum + (item.price || 0), 0)
        + (current ? (current.price || 0) : 0);
    if (totalCount > 1) {
        label.innerText = `Simpan ${totalCount} Menu${totalAmount > 0 ? ` • Rp ${totalAmount.toLocaleString("id-ID")}` : ""}`;
    } else {
        label.innerText = "Simpan Pesanan";
    }
}

function removeDraftOrderItem(index) {
    draftOrderItems.splice(index, 1);
    renderDraftOrderItems();
}

function renderDraftOrderItems() {
    const section = document.getElementById("order-draft-section");
    const list = document.getElementById("order-draft-list");
    const countEl = document.getElementById("draft-count");
    const totalEl = document.getElementById("draft-total");
    if (!section || !list) return;

    if (!draftOrderItems.length) {
        section.classList.add("hidden");
        list.innerHTML = "";
        updateSubmitButtonLabel();
        return;
    }

    section.classList.remove("hidden");
    if (countEl) countEl.innerText = draftOrderItems.length;
    const total = draftOrderItems.reduce((sum, item) => sum + (item.price || 0), 0);
    if (totalEl) totalEl.innerText = total > 0 ? `Total: Rp ${total.toLocaleString("id-ID")}` : "";

    list.innerHTML = "";
    draftOrderItems.forEach((item, index) => {
        const li = document.createElement("li");
        li.className = "flex items-start justify-between gap-2 rounded-lg bg-white border border-indigo-100 px-2.5 py-2 text-xs";

        const info = document.createElement("div");
        info.className = "min-w-0";
        const title = document.createElement("p");
        title.className = "font-semibold text-slate-800 break-words";
        title.innerText = `${item.item_name} · ${item.vendor}`;
        info.appendChild(title);
        if (item.notes) {
            const note = document.createElement("p");
            note.className = "text-[11px] text-slate-500 italic break-words";
            note.innerText = `Catatan: ${item.notes}`;
            info.appendChild(note);
        }

        const right = document.createElement("div");
        right.className = "flex items-center gap-1.5 flex-shrink-0";
        const priceEl = document.createElement("span");
        priceEl.className = "font-bold text-slate-900 text-[11px] whitespace-nowrap";
        priceEl.innerText = item.price > 0 ? `Rp ${item.price.toLocaleString("id-ID")}` : "Belum di-set";
        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "w-6 h-6 flex items-center justify-center rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold transition";
        removeBtn.title = "Hapus menu dari pesanan";
        removeBtn.setAttribute("aria-label", `Hapus ${item.item_name}`);
        removeBtn.innerText = "✕";
        removeBtn.addEventListener("click", () => removeDraftOrderItem(index));
        right.appendChild(priceEl);
        right.appendChild(removeBtn);

        li.appendChild(info);
        li.appendChild(right);
        list.appendChild(li);
    });
    updateSubmitButtonLabel();
}

function buildOrderNotificationText(userName, ordersInput) {
    const coordName = currentSession ? currentSession.coordinator_name : "Koordinator";
    const orders = Array.isArray(ordersInput) ? ordersInput : [ordersInput];
    const lines = orders.map((order) => {
        const notes = order.notes ? ` (Catatan: ${order.notes})` : "";
        const price = order.price > 0 ? ` - Rp ${Number(order.price).toLocaleString("id-ID")}` : "";
        return `• *${order.item_name}* (${order.vendor})${price}${notes}`;
    });
    const total = orders.reduce((sum, order) => sum + (Number(order.price) || 0), 0);
    let text = `Halo kak ${coordName}, aku ${userName} sudah titip pesanan:\n${lines.join("\n")}`;
    if (orders.length > 1 && total > 0) {
        text += `\nTotal: Rp ${total.toLocaleString("id-ID")}`;
    }
    text += `\n\nTolong dicek ya kak, makasih! 🙏`;
    return text;
}

function buildWhatsAppUrl(userName, ordersOrVendor, itemName, notes) {
    const orders = Array.isArray(ordersOrVendor)
        ? ordersOrVendor
        : [{ vendor: ordersOrVendor, item_name: itemName, notes: notes, price: 0 }];
    const text = buildOrderNotificationText(userName, orders);

    let phone = currentSession && currentSession.coordinator_phone ? currentSession.coordinator_phone.replace(/[^0-9]/g, "") : "";
    if (phone.startsWith("0")) {
        phone = "62" + phone.slice(1);
    }

    if (phone) {
        return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
    }
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

window.notifySpecificOrder = function(userName, vendor, itemName, notes) {
    const url = buildWhatsAppUrl(userName, vendor, itemName, notes);
    window.open(url, "_blank");
};

window.cancelMyOrder = async function(orderId, userName) {
    if (!confirm(`Batalkan pesanan untuk "${userName}"?`)) return;
    try {
        const resp = await fetch(`/api/v1/orders/${orderId}`, {
            method: "DELETE"
        });
        if (resp.ok) {
            await loadOrders();
            await fetchSuggestions();
            showToast("Pesanan berhasil dibatalkan.", "success");
        } else {
            showToast("Gagal membatalkan pesanan.", "error");
        }
    } catch (err) {
        showToast("Terjadi kesalahan jaringan.", "error");
    }
};

window.claimPaid = async function(orderId) {
    if (!confirm("Tandai pesanan ini sudah kamu bayar lunas? Status akan menunggu konfirmasi Koordinator.")) return;
    try {
        const resp = await fetch(`/api/v1/orders/${orderId}/claim-paid`, {
            method: "POST"
        });
        if (resp.ok) {
            showToast("Berhasil ditandai sudah bayar! Menunggu konfirmasi Koordinator. 👍", "success");
            await loadOrders();
        } else {
            const err = await resp.json();
            showToast(err.detail || "Gagal menandai pembayaran.", "error");
        }
    } catch (e) {
        showToast("Terjadi kesalahan jaringan.", "error");
    }
};

window.openEditOrderModal = function(orderId, userName, vendor, itemName, notes, price) {
    const modal = document.getElementById("modal-order");
    document.getElementById("modal-step-form").classList.remove("hidden");
    document.getElementById("modal-step-success").classList.add("hidden");

    document.getElementById("modal-title").innerHTML = "<span>✏️</span> Edit Pesanan Kamu";
    document.getElementById("edit-order-id").value = orderId;
    document.getElementById("input-username").value = userName;
    document.getElementById("input-tenant").value = vendor;
    document.getElementById("input-menu").value = itemName;
    document.getElementById("input-notes").value = notes || "";
    document.getElementById("input-price").value = price > 0 ? price : "";
    
    draftOrderItems = [];
    renderDraftOrderItems();
    const addAnotherBtn = document.getElementById("btn-add-another-menu");
    if (addAnotherBtn) addAnotherBtn.classList.add("hidden");
    const label = document.getElementById("btn-submit-order-label");
    if (label) label.innerText = "Simpan Perubahan";

    modal.classList.remove("hidden");
    modal.classList.add("flex");
    document.getElementById("input-menu").focus();
};

function setupQuickNames() {
    const savedName = getSavedUsername();
    if (savedName) {
        document.getElementById("input-username").value = savedName;
    }

    document.querySelectorAll(".name-tag").forEach(btn => {
        btn.addEventListener("click", () => {
            const name = btn.innerText.trim();
            document.getElementById("input-username").value = name;
            saveUsername(name);
        });
    });
}

function setupModalHandlers() {
    const modal = document.getElementById("modal-order");
    const openBtn = document.getElementById("btn-open-order-modal");
    const mobileOpenBtn = document.getElementById("btn-mobile-open-order-modal");
    const closeBtn = document.getElementById("btn-close-modal");
    const finishBtn = document.getElementById("btn-finish-and-view-table");

    function openModal() {
        if (!currentSession || currentSession.status !== "OPEN") {
            showToast("Sesi pemesanan sudah ditutup!", "warning");
            return;
        }
        document.getElementById("modal-step-form").classList.remove("hidden");
        document.getElementById("modal-step-success").classList.add("hidden");
        
        // Reset modal to create mode
        document.getElementById("modal-title").innerHTML = "<span>🍜</span> Tambah Pesanan Baru";
        document.getElementById("edit-order-id").value = "";
        draftOrderItems = [];
        renderDraftOrderItems();
        const addAnotherBtn = document.getElementById("btn-add-another-menu");
        if (addAnotherBtn) addAnotherBtn.classList.remove("hidden");
        document.getElementById("input-tenant").value = "";
        document.getElementById("input-menu").value = "";
        document.getElementById("input-notes").value = "";
        document.getElementById("input-price").value = "";
        updateMenuDatalist();
        updateSubmitButtonLabel();

        modal.classList.remove("hidden");
        modal.classList.add("flex");

        const savedName = getSavedUsername();
        if (savedName) {
            document.getElementById("input-username").value = savedName;
            document.getElementById("input-tenant").focus();
        } else {
            document.getElementById("input-username").focus();
        }
    }

    function closeModal() {
        modal.classList.add("hidden");
        modal.classList.remove("flex");
    }

    if (openBtn) openBtn.addEventListener("click", openModal);
    if (mobileOpenBtn) mobileOpenBtn.addEventListener("click", openModal);
    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    if (finishBtn) finishBtn.addEventListener("click", closeModal);

    modal.addEventListener("click", (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !modal.classList.contains("hidden")) {
            closeModal();
        }
    });
}

function setupQuickReopenEventListeners() {
    const btn5 = document.getElementById("btn-quick-reopen-5");
    const btn10 = document.getElementById("btn-quick-reopen-10");

    async function quickReopen(minutes) {
        if (!currentSession) return;
        let pin = localStorage.getItem("titip_makan_coordinator_pin") || "1234";
        try {
            let resp = await fetch(`/api/v1/sessions/${currentSession.id}/cutoff`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    "X-Coordinator-Pin": pin
                },
                body: JSON.stringify({
                    extend_minutes: minutes,
                    close_now: false
                })
            });

            if (resp.status === 403) {
                const promptedPin = prompt("Masukkan PIN Koordinator untuk membuka sesi sementara:", "1234");
                if (!promptedPin) return;
                pin = promptedPin;
                localStorage.setItem("titip_makan_coordinator_pin", pin);
                resp = await fetch(`/api/v1/sessions/${currentSession.id}/cutoff`, {
                    method: "PATCH",
                    headers: {
                        "Content-Type": "application/json",
                        "X-Coordinator-Pin": pin
                    },
                    body: JSON.stringify({
                        extend_minutes: minutes,
                        close_now: false
                    })
                });
            }

            if (resp.ok) {
                showToast(`Sesi berhasil dibuka kembali sementara selama ${minutes} menit! 🎉`, "success");
                await fetchActiveSession();
            } else {
                showToast("Gagal membuka sesi sementara.", "error");
            }
        } catch (e) {
            showToast("Terjadi kesalahan jaringan.", "error");
        }
    }

    if (btn5) btn5.addEventListener("click", () => quickReopen(5));
    if (btn10) btn10.addEventListener("click", () => quickReopen(10));
}

function setupFormEventListeners() {
    const tenantInput = document.getElementById("input-tenant");
    tenantInput.addEventListener("input", () => {
        updateMenuDatalist();
        syncPriceWithTenant();
        updateSubmitButtonLabel();
    });
    tenantInput.addEventListener("change", () => {
        updateMenuDatalist();
        syncPriceWithTenant();
        updateSubmitButtonLabel();
    });

    const menuInput = document.getElementById("input-menu");
    menuInput.addEventListener("input", () => {
        handleMenuInput();
        updateSubmitButtonLabel();
    });
    menuInput.addEventListener("change", () => {
        handleMenuInput();
        updateSubmitButtonLabel();
    });

    ["input-notes", "input-price"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener("input", updateSubmitButtonLabel);
            el.addEventListener("change", updateSubmitButtonLabel);
        }
    });

    const addAnotherBtn = document.getElementById("btn-add-another-menu");
    if (addAnotherBtn) {
        addAnotherBtn.addEventListener("click", () => {
            const tenant = document.getElementById("input-tenant").value.trim();
            const menu = document.getElementById("input-menu").value.trim();
            if (!tenant) {
                showToast("Harap isi nama tenant / warung terlebih dahulu!", "warning");
                document.getElementById("input-tenant").focus();
                return;
            }
            if (!menu) {
                showToast("Harap isi menu pesanan terlebih dahulu!", "warning");
                document.getElementById("input-menu").focus();
                return;
            }
            if (draftOrderItems.length >= 20) {
                showToast("Maksimal 20 menu dalam satu pesanan.", "warning");
                return;
            }
            const item = getCurrentItemDraft();
            if (!item) return;
            draftOrderItems.push(item);

            // Keep the current tenant so adding another menu from the same warung only needs the menu name.
            document.getElementById("input-menu").value = "";
            document.getElementById("input-notes").value = "";
            document.getElementById("input-price").value = "";
            updateMenuDatalist();
            renderDraftOrderItems();
            document.getElementById("input-menu").focus();
            showToast(`Menu ditambahkan (${draftOrderItems.length} menu). Isi menu lain atau klik Simpan.`, "success");
            // Tenant stays filled for quick same-warung orders; change it if the next menu is from another tenant.
        });
    }

    const wheelOpenItemBtn = document.getElementById("wheel-open-item");
    if (wheelOpenItemBtn) {
        wheelOpenItemBtn.addEventListener("click", () => {
            window.MenuWheel.open({
                mode: "item",
                onApply: (candidate) => {
                    const targetTenant = document.getElementById("input-tenant");
                    const targetMenu = document.getElementById("input-menu");
                    const targetPrice = document.getElementById("input-price");

                    targetTenant.value = candidate.vendor;
                    targetMenu.value = candidate.label;
                    targetPrice.value = candidate.price != null ? candidate.price : "";

                    [targetTenant, targetMenu, targetPrice].forEach((el) => {
                        el.dispatchEvent(new Event("input", { bubbles: true }));
                        el.dispatchEvent(new Event("change", { bubbles: true }));
                    });
                }
            });
        });
    }

    const form = document.getElementById("order-form");
    form.addEventListener("submit", async (e) => {
        e.preventDefault();

        if (!currentSession || currentSession.status !== "OPEN") {
            showToast("Sesi pemesanan sudah ditutup atau tidak aktif!", "warning");
            return;
        }

        const username = document.getElementById("input-username").value.trim();
        const tenant = document.getElementById("input-tenant").value.trim();
        const menu = document.getElementById("input-menu").value.trim();
        const notes = document.getElementById("input-notes").value.trim();
        const priceInput = document.getElementById("input-price").value.trim();
        const price = priceInput ? parseInt(priceInput, 10) : 0;

        if (!username) {
            showToast("Harap masukkan nama Anda!", "warning");
            document.getElementById("input-username").focus();
            return;
        }

        const editOrderId = document.getElementById("edit-order-id").value;
        const submitBtn = document.getElementById("btn-submit-order");

        if (editOrderId) {
            if (!tenant) {
                showToast("Harap isi nama tenant / warung!", "warning");
                document.getElementById("input-tenant").focus();
                return;
            }
            if (!menu) {
                showToast("Harap isi menu pesanan!", "warning");
                document.getElementById("input-menu").focus();
                return;
            }
            saveUsername(username);
            submitBtn.disabled = true;
            submitBtn.innerText = "Memperbarui...";
            try {
                const resp = await fetch(`/api/v1/orders/${editOrderId}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        vendor: tenant,
                        item_name: menu,
                        variant: "",
                        notes: notes,
                        price: price
                    })
                });
                if (!resp.ok) {
                    const err = await resp.json();
                    showToast(`Gagal: ${err.detail || "Gagal memperbarui pesanan"}`, "error");
                    return;
                }
                document.getElementById("modal-order").classList.add("hidden");
                document.getElementById("modal-order").classList.remove("flex");
                document.getElementById("edit-order-id").value = "";
                await loadOrders();
                await fetchSuggestions();
                showToast("Pesanan kamu berhasil diperbarui! ✨", "success");
            } catch (err) {
                showToast("Terjadi kesalahan jaringan.", "error");
            } finally {
                submitBtn.disabled = false;
                submitBtn.innerHTML = '<span>💾</span> <span id="btn-submit-order-label">Simpan Pesanan</span>';
                updateSubmitButtonLabel();
            }
            return;
        }

        // A leftover tenant alone (after "Tambah Menu Lain") must not block submitting the draft.
        const currentLineStarted = Boolean(menu || notes || priceInput || !draftOrderItems.length);
        let currentItem = null;
        if (currentLineStarted) {
            if (!tenant) {
                showToast("Harap isi nama tenant / warung!", "warning");
                document.getElementById("input-tenant").focus();
                return;
            }
            if (!menu) {
                showToast("Harap isi menu pesanan!", "warning");
                document.getElementById("input-menu").focus();
                return;
            }
            currentItem = {
                vendor: tenant,
                item_name: menu,
                variant: "",
                notes: notes,
                price: Number.isNaN(price) || price < 0 ? 0 : price
            };
        }

        const itemsToSubmit = [...draftOrderItems];
        if (currentItem) {
            itemsToSubmit.push(currentItem);
        }
        if (!itemsToSubmit.length) {
            showToast("Tambahkan minimal satu menu terlebih dahulu!", "warning");
            document.getElementById("input-tenant").focus();
            return;
        }

        saveUsername(username);

        submitBtn.disabled = true;
        submitBtn.innerText = itemsToSubmit.length > 1 ? `Menyimpan ${itemsToSubmit.length} menu...` : "Menyimpan...";

        try {
            let savedOrders = [];
            if (itemsToSubmit.length === 1) {
                const single = itemsToSubmit[0];
                const resp = await fetch(`/api/v1/sessions/${currentSession.id}/orders`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        user_name: username,
                        vendor: single.vendor,
                        item_name: single.item_name,
                        variant: single.variant || "",
                        notes: single.notes || "",
                        price: single.price || 0
                    })
                });
                if (!resp.ok) {
                    const err = await resp.json().catch(() => ({}));
                    showToast(`Gagal: ${err.detail || "Gagal menyimpan pesanan"}`, "error");
                    return;
                }
                savedOrders = [await resp.json()];
            } else {
                const resp = await fetch(`/api/v1/sessions/${currentSession.id}/orders/batch`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        user_name: username,
                        items: itemsToSubmit
                    })
                });
                if (!resp.ok) {
                    const err = await resp.json().catch(() => ({}));
                    showToast(`Gagal: ${err.detail || "Gagal menyimpan pesanan"}`, "error");
                    return;
                }
                const batch = await resp.json();
                savedOrders = batch.orders || [];
            }

            lastSavedOrder = savedOrders[savedOrders.length - 1] || null;
            draftOrderItems = [];
            renderDraftOrderItems();
            document.getElementById("input-tenant").value = "";
            document.getElementById("input-menu").value = "";
            document.getElementById("input-notes").value = "";
            document.getElementById("input-price").value = "";
            updateMenuDatalist();

            await loadOrders();
            await fetchSuggestions();

            showSuccessNotificationStep(savedOrders);
            showToast(
                savedOrders.length > 1
                    ? `${savedOrders.length} menu tersimpan sekaligus! Silakan beri notif ke koordinator.`
                    : "Pesanan tersimpan! Silakan beri notif ke koordinator.",
                "success"
            );

        } catch (err) {
            console.error("Error saving order:", err);
            showToast("Terjadi kesalahan jaringan.", "error");
        } finally {
            submitBtn.disabled = false;
            submitBtn.innerHTML = '<span>💾</span> <span id="btn-submit-order-label">Simpan Pesanan</span>';
            updateSubmitButtonLabel();
        }
    });
}

function showSuccessNotificationStep(ordersInput) {
    const orders = Array.isArray(ordersInput) ? ordersInput : [ordersInput];
    const firstOrder = orders[0];
    document.getElementById("modal-step-form").classList.add("hidden");
    const successStep = document.getElementById("modal-step-success");
    successStep.classList.remove("hidden");

    const totalAmount = orders.reduce((sum, order) => sum + (Number(order.price) || 0), 0);
    const itemsHtml = orders.map((order) => `
        <div class="flex justify-between items-start gap-2">
            <div class="min-w-0">
                <p class="font-semibold text-indigo-700 break-words">${escapeHtmlText(order.item_name)} <span class="text-slate-500 font-normal">(${escapeHtmlText(order.vendor)})</span></p>
                ${order.notes ? `<p class="text-[11px] text-slate-500 italic break-words">"${escapeHtmlText(order.notes)}"</p>` : ""}
            </div>
            <span class="font-semibold text-slate-900 whitespace-nowrap">${order.price > 0 ? `Rp ${order.price.toLocaleString("id-ID")}` : "Belum di-set"}</span>
        </div>
    `).join("");

    const preview = document.getElementById("order-success-preview");
    preview.innerHTML = `
        <div class="flex justify-between border-b border-slate-200 pb-1.5">
            <span class="text-slate-500">Pemesan:</span>
            <span class="font-bold text-slate-800">${escapeHtmlText(firstOrder.user_name)}</span>
        </div>
        <div class="space-y-1.5 border-b border-slate-200 pb-1.5">
            <p class="text-slate-500">${orders.length > 1 ? `Menu (${orders.length}):` : "Tenant & Menu:"}</p>
            ${itemsHtml}
        </div>
        <div class="flex justify-between pt-1">
            <span class="text-slate-500">${orders.length > 1 ? "Total:" : "Biaya:"}</span>
            <span class="font-bold text-slate-900">${totalAmount > 0 ? `Rp ${totalAmount.toLocaleString("id-ID")}` : "Belum di-set (Diisi Koordinator)"}</span>
        </div>
    `;

    const waUrl = buildWhatsAppUrl(firstOrder.user_name, orders);
    const waBtn = document.getElementById("btn-wa-notify-coordinator");
    waBtn.href = waUrl;

    const copyBtn = document.getElementById("btn-copy-wa-msg");
    copyBtn.onclick = async () => {
        const text = buildOrderNotificationText(firstOrder.user_name, orders);
        await navigator.clipboard.writeText(text);
        showToast("Teks notifikasi WhatsApp disalin!", "success");
    };
}

function startCountdown(cutoffIsoString) {
    if (countdownInterval) clearInterval(countdownInterval);

    const timerElem = document.getElementById("countdown-timer");
    if (!cutoffIsoString) {
        timerElem.innerText = "Tanpa Batas";
        return;
    }

    const cutoffDate = parseUtcDate(cutoffIsoString);
    if (!cutoffDate) {
        timerElem.innerText = "Tanpa Batas";
        return;
    }

    const cutoffTime = cutoffDate.getTime();

    function update() {
        const now = new Date().getTime();
        const diff = cutoffTime - now;

        if (diff <= 0) {
            timerElem.innerText = "DITUTUP";
            timerElem.className = "text-base sm:text-lg font-bold text-rose-600";
            if (countdownInterval) clearInterval(countdownInterval);
            fetchActiveSession();
            return;
        }

        const minutes = Math.floor(diff / 60000);
        const seconds = Math.floor((diff % 60000) / 1000);
        timerElem.innerText = `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
    }

    update();
    countdownInterval = setInterval(update, 1000);
}

document.addEventListener("DOMContentLoaded", initApp);
