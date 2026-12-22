import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, collection, getDocs, deleteDoc, query, orderBy } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

const fbApp = initializeApp(firebaseConfig);
const auth = getAuth(fbApp);
const db = getFirestore(fbApp);

const DEFAULT_CONFIG = {
    currentUnit: 'Tatuapé',
    whatsappPhone: '',
    professionals: ['Dra. Luciane Pisanelli', 'David', 'Elaine'],
    actives: [
        { id: 'act-1', name: 'Minoxidil 0,5%', unit: 'ml', step: 0.5, defaultQty: 1.5 },
        { id: 'act-2', name: 'Finasterida 0,05%', unit: 'ml', step: 0.5, defaultQty: 1.0 },
        { id: 'act-3', name: 'Dutasterida 0,05%', unit: 'ml', step: 0.5, defaultQty: 1.0 },
        { id: 'act-4', name: 'Biotina 5mg', unit: 'ml', step: 0.5, defaultQty: 0.5 }
    ],
    medications: [
        { id: 'med-1', name: 'Vitamina B12', unit: 'ampola', defaultQty: 1 },
        { id: 'med-2', name: 'Vitamina D 6000 UI', unit: 'ampola', defaultQty: 1 },
        { id: 'med-3', name: 'Ferro', unit: 'ampola', defaultQty: 1 }
    ],
    materials: [
        { id: 'mat-1', name: 'Agulha Rosa 18G', unit: 'un', defaultQty: 1 },
        { id: 'mat-2', name: 'Agulha Cinza 22G', unit: 'un', defaultQty: 1 },
        { id: 'mat-3', name: 'Agulha Amarela 30g', unit: 'un', defaultQty: 1 },
        { id: 'mat-4', name: 'Seringa 3ml', unit: 'un', defaultQty: 1 },
        { id: 'mat-5', name: 'Seringa 5ml', unit: 'un', defaultQty: 1 },
        { id: 'mat-6', name: 'Seringa 10ml', unit: 'un', defaultQty: 1 }
    ],
    protocols: [
        {
            id: 'prot-1',
            name: 'Capilar Masculino',
            icon: 'user',
            items: [{ activeId: 'act-1', qty: 1.5 }, { activeId: 'act-2', qty: 1.0 }],
            medications: [],
            materials: []
        },
        {
            id: 'prot-2',
            name: 'Capilar Feminino',
            icon: 'sparkles',
            items: [{ activeId: 'act-1', qty: 1.5 }, { activeId: 'act-4', qty: 1.0 }],
            medications: [],
            materials: []
        }
    ]
};

let appState = { ...structuredClone(DEFAULT_CONFIG), applications: [] };
let currentSyringe = [];
let currentMedications = [];
let currentMaterials = [];
let selectedProtocolIds = [];
let editingApplicationId = null;
let pendingConfirmAction = null;
let toastTimer = null;

let sigCanvas = null;
let sigCtx = null;
let isDrawingSig = false;
let hasSignature = false;
let savedSignatureDataUrl = null;

function todayISO() {
    const d = new Date();
    return new Date(d - d.getTimezoneOffset() * 60000).toISOString().split('T')[0];
}
function monthISO() { return todayISO().slice(0, 7); }
function formatDecimalBR(n) {
    return (parseFloat(n) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}
function formatDateBR(iso) {
    return /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('/') : (iso || '');
}
function toTitleCase(s) {
    return (s || '').trim().split(/\s+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
}
function escapeHtml(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}
function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    document.getElementById('toast-msg').textContent = msg;
    el.classList.remove('opacity-0');
    el.classList.add('opacity-100');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        el.classList.add('opacity-0');
        el.classList.remove('opacity-100');
    }, 2500);
}

// =========================================================
// AUTENTICAÇÃO (FIREBASE AUTH)
// =========================================================
document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('login-error');
    const btn = document.getElementById('login-submit-btn');
    errEl.classList.add('hidden');
    btn.disabled = true;
    try {
        await signInWithEmailAndPassword(
            auth,
            document.getElementById('login-email').value.trim(),
            document.getElementById('login-password').value
        );
    } catch (err) {
        errEl.textContent = 'E-mail ou senha inválidos.';
        errEl.classList.remove('hidden');
    } finally {
        btn.disabled = false;
    }
});

window.logoutUser = () => signOut(auth);

onAuthStateChanged(auth, async (user) => {
    const loginView = document.getElementById('view-login');
    const shell = document.getElementById('app-shell');
    if (!user) {
        shell.classList.add('hidden');
        loginView.classList.remove('hidden');
        if (window.lucide) lucide.createIcons();
        return;
    }
    loginView.classList.add('hidden');
    shell.classList.remove('hidden');
    document.getElementById('auth-user-label').textContent = user.email;
    await loadFirestoreData();
    document.getElementById('app-date').value = todayISO();
    document.getElementById('dash-filter-month').value = monthISO();
    renderApplicationTab();
    initSignaturePad();
    if (window.lucide) lucide.createIcons();
});

// =========================================================
// FIRESTORE
// =========================================================
async function loadFirestoreData() {
    const cfgRef = doc(db, 'config', 'main');
    const cfgSnap = await getDoc(cfgRef);
    if (cfgSnap.exists()) {
        appState = {
            ...structuredClone(DEFAULT_CONFIG),
            ...cfgSnap.data(),
            applications: appState.applications
        };
    } else {
        await setDoc(cfgRef, DEFAULT_CONFIG);
        appState = { ...structuredClone(DEFAULT_CONFIG), applications: [] };
    }
    const qApps = query(collection(db, 'applications'), orderBy('date', 'desc'));
    const snapApps = await getDocs(qApps);
    appState.applications = snapApps.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function saveConfigDoc() {
    const { applications, ...cfg } = appState;
    await setDoc(doc(db, 'config', 'main'), cfg, { merge: true });
}

// =========================================================
// ASSINATURA DIGITAL (BASE64 COMPACTADO NO FIRESTORE)
// =========================================================
function initSignaturePad() {
    sigCanvas = document.getElementById('signature-canvas');
    if (!sigCanvas) return;
    sigCtx = sigCanvas.getContext('2d');
    const rect = sigCanvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    sigCanvas.width = Math.max(1, rect.width * dpr);
    sigCanvas.height = Math.max(1, rect.height * dpr);
    sigCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sigCtx.strokeStyle = '#013425';
    sigCtx.lineWidth = 2.5;
    sigCtx.lineCap = 'round';

    const pos = e => {
        const r = sigCanvas.getBoundingClientRect();
        const p = e.touches ? e.touches[0] : e;
        return { x: p.clientX - r.left, y: p.clientY - r.top };
    };
    const start = e => {
        e.preventDefault();
        isDrawingSig = true;
        const { x, y } = pos(e);
        sigCtx.beginPath();
        sigCtx.moveTo(x, y);
    };
    const move = e => {
        if (!isDrawingSig) return;
        e.preventDefault();
        const { x, y } = pos(e);
        sigCtx.lineTo(x, y);
        sigCtx.stroke();
        hasSignature = true;
        document.getElementById('sig-status-badge').textContent = 'Assinatura registrada';
        document.getElementById('sig-placeholder')?.classList.add('hidden');
    };
    const end = () => {
        if (!isDrawingSig) return;
        isDrawingSig = false;
        if (hasSignature) savedSignatureDataUrl = sigCanvas.toDataURL('image/jpeg', 0.55);
    };
    sigCanvas.onmousedown = start;
    sigCanvas.onmousemove = move;
    window.onmouseup = end;
    sigCanvas.ontouchstart = start;
    sigCanvas.ontouchmove = move;
    window.ontouchend = end;
}

window.clearSignaturePad = () => {
    if (sigCanvas && sigCtx) sigCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
    hasSignature = false;
    savedSignatureDataUrl = null;
    document.getElementById('sig-status-badge').textContent = 'Pendente';
    document.getElementById('sig-placeholder')?.classList.remove('hidden');
};

function drawSavedSignatureOnCanvas(dataUrl) {
    if (!dataUrl || !sigCanvas || !sigCtx) return;
    const img = new Image();
    img.onload = () => {
        const rect = sigCanvas.getBoundingClientRect();
        sigCtx.clearRect(0, 0, rect.width, rect.height);
        sigCtx.drawImage(img, 0, 0, rect.width, rect.height);
        hasSignature = true;
        savedSignatureDataUrl = dataUrl;
        document.getElementById('sig-status-badge').textContent = 'Assinatura registrada';
        document.getElementById('sig-placeholder')?.classList.add('hidden');
    };
    img.src = dataUrl;
}

// =========================================================
// NAVEGAÇÃO & UNIDADE
// =========================================================
window.switchTab = (tab) => {
    ['aplicacao', 'dashboard', 'config'].forEach(t => {
        document.getElementById(`view-${t}`).classList.toggle('hidden', t !== tab);
        const nav = document.getElementById(`nav-${t}`);
        nav.className = t === tab
            ? 'flex flex-col items-center justify-center gap-1 text-[#013425] font-extrabold'
            : 'flex flex-col items-center justify-center gap-1 text-gray-400 font-semibold';
    });
    if (tab === 'aplicacao') {
        requestAnimationFrame(() => initSignaturePad());
    }
    if (tab === 'dashboard') renderDashboard();
    if (tab === 'config') renderConfig();
    if (window.lucide) lucide.createIcons();
};

window.setGlobalUnit = (unit) => {
    appState.currentUnit = unit;
    const isTat = unit === 'Tatuapé';
    document.getElementById('toggle-unit-tatuape').className = isTat
        ? 'h-11 rounded-xl text-sm font-extrabold bg-white text-[#013425]'
        : 'h-11 rounded-xl text-sm font-bold text-emerald-100/80';
    document.getElementById('toggle-unit-santana').className = !isTat
        ? 'h-11 rounded-xl text-sm font-extrabold bg-white text-[#013425]'
        : 'h-11 rounded-xl text-sm font-bold text-emerald-100/80';
};

window.applyTitleCaseLive = (el) => {
    el.value = el.value.replace(/\S+/g, w => w[0].toUpperCase() + w.slice(1));
};
window.toTitleCase = toTitleCase;

function updateEditModeBanner() {
    const banner = document.getElementById('edit-mode-banner');
    const saveBtnText = document.getElementById('btn-save-only-text');
    if (!banner) return;
    if (editingApplicationId) {
        const patient = document.getElementById('app-patient').value || 'Paciente';
        document.getElementById('edit-mode-subtitle').textContent = patient;
        banner.classList.remove('hidden');
        if (saveBtnText) saveBtnText.textContent = 'Atualizar Registro';
    } else {
        banner.classList.add('hidden');
        if (saveBtnText) saveBtnText.textContent = 'Apenas Salvar Registro';
    }
}

window.cancelEditApplication = () => {
    editingApplicationId = null;
    updateEditModeBanner();
    window.clearSyringe(true);
};

// =========================================================
// ABA 1: APLICAÇÃO
// =========================================================
function renderApplicationTab() {
    window.setGlobalUnit(appState.currentUnit);
    updateEditModeBanner();

    const profSelect = document.getElementById('app-professional');
    const currentProf = profSelect.value;
    profSelect.innerHTML = appState.professionals
        .map(p => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`)
        .join('');
    if (currentProf && appState.professionals.includes(currentProf)) {
        profSelect.value = currentProf;
    }

    document.getElementById('patients-datalist').innerHTML = [...new Set(
        appState.applications.map(a => a.patient).filter(Boolean)
    )].map(p => `<option value="${escapeHtml(p)}">`).join('');

    const names = selectedProtocolIds
        .map(id => appState.protocols.find(p => p.id === id)?.name)
        .filter(Boolean);
    document.getElementById('selected-protocols-label').textContent = names.length
        ? `Selecionados: ${names.join(' + ')}`
        : 'Toque para combinar 1 ou mais';

    document.getElementById('protocol-carousel').innerHTML = appState.protocols.map(prot => {
        const active = selectedProtocolIds.includes(prot.id);
        return `<button type="button" onclick="toggleProtocol('${prot.id}')"
            class="snap-start shrink-0 w-36 p-3.5 rounded-2xl text-left border-2 ${active ? 'border-[#013425] bg-[#013425]/5' : 'border-transparent bg-white'}">
            <p class="font-extrabold text-xs text-[#013425]">${escapeHtml(prot.name)}</p>
            <p class="text-[11px] text-gray-500 mt-0.5">${(prot.items || []).length} ativos</p>
        </button>`;
    }).join('');

    renderListCards('syringe-cards-list', 'syringe-count-badge', currentSyringe, 'syringe');
    renderListCards('medications-cards-list', 'medications-count-badge', currentMedications, 'med');
    renderListCards('materials-cards-list', 'materials-count-badge', currentMaterials, 'mat');
    updateFloatingTotal();
    if (window.lucide) lucide.createIcons();
}

function renderListCards(containerId, badgeId, arr, kind) {
    document.getElementById(badgeId).textContent = `${arr.length} itens`;
    const el = document.getElementById(containerId);
    if (!arr.length) {
        el.innerHTML = `<div class="bg-white rounded-2xl p-4 text-center text-xs text-gray-400 border">Nenhum item.</div>`;
        return;
    }
    el.innerHTML = arr.map((it, idx) => `
        <div class="bg-white rounded-2xl p-3.5 border flex items-center justify-between gap-2">
            <div class="min-w-0 flex-1">
                <p class="font-extrabold text-sm truncate">${escapeHtml(it.name)}</p>
                <p class="text-[11px] text-gray-400">${escapeHtml(it.unit)}</p>
            </div>
            <div class="flex items-center gap-1.5">
                <button type="button" onclick="stepItem('${kind}',${idx},-1)" class="w-10 h-10 rounded-full bg-[#013425] text-white font-bold">-</button>
                <span class="min-w-[54px] text-center font-extrabold text-sm">${formatDecimalBR(it.qty)}</span>
                <button type="button" onclick="stepItem('${kind}',${idx},1)" class="w-10 h-10 rounded-full bg-[#013425] text-white font-bold">+</button>
                <button type="button" onclick="delItem('${kind}',${idx})" class="w-9 h-9 text-red-500 font-bold">✕</button>
            </div>
        </div>`).join('');
}

window.toggleProtocol = (id) => {
    const prot = appState.protocols.find(p => p.id === id);
    if (!prot) return;
    if (selectedProtocolIds.includes(id)) {
        selectedProtocolIds = selectedProtocolIds.filter(x => x !== id);
    } else {
        selectedProtocolIds.push(id);
        (prot.items || []).forEach(it => {
            const act = appState.actives.find(a => a.id === it.activeId);
            if (!act) return;
            const ex = currentSyringe.find(x => x.activeId === act.id);
            if (ex) ex.qty += it.qty;
            else currentSyringe.push({ activeId: act.id, name: act.name, unit: act.unit, step: act.step || 0.5, qty: it.qty });
        });
    }
    renderApplicationTab();
};

window.stepItem = (kind, idx, dir) => {
    const arr = kind === 'syringe' ? currentSyringe : kind === 'med' ? currentMedications : currentMaterials;
    const step = kind === 'syringe' ? (arr[idx].step || 0.5) : 1;
    arr[idx].qty = Math.max(step, Math.round((arr[idx].qty + dir * step) * 100) / 100);
    renderApplicationTab();
};

window.delItem = (kind, idx) => {
    const arr = kind === 'syringe' ? currentSyringe : kind === 'med' ? currentMedications : currentMaterials;
    arr.splice(idx, 1);
    renderApplicationTab();
};

function updateFloatingTotal() {
    const ml = currentSyringe.filter(i => i.unit === 'ml').reduce((s, i) => s + (parseFloat(i.qty) || 0), 0);
    document.getElementById('floating-total-ml').textContent = formatDecimalBR(ml);
}

// Modais de inclusão
window.openAddActiveModal = () => { renderAddActiveModalList(); openModal('modal-add-active'); };
window.renderAddActiveModalList = () => {
    const t = (document.getElementById('search-active-modal').value || '').toLowerCase();
    document.getElementById('modal-actives-list').innerHTML = appState.actives
        .filter(a => a.name.toLowerCase().includes(t))
        .map(a => `<button type="button" onclick="addActive('${a.id}')" class="w-full p-3.5 bg-gray-50 rounded-xl flex justify-between font-bold text-sm"><span>${escapeHtml(a.name)}</span><span>+</span></button>`)
        .join('');
};
window.addActive = (id) => {
    const a = appState.actives.find(x => x.id === id);
    if (a) currentSyringe.push({ activeId: a.id, name: a.name, unit: a.unit, step: a.step || 0.5, qty: a.defaultQty || 1 });
    closeModal('modal-add-active');
    renderApplicationTab();
};

window.openAddMedicationModal = () => { renderAddMedicationModalList(); openModal('modal-add-medication'); };
window.renderAddMedicationModalList = () => {
    const t = (document.getElementById('search-medication-modal').value || '').toLowerCase();
    document.getElementById('modal-medications-list').innerHTML = appState.medications
        .filter(m => m.name.toLowerCase().includes(t))
        .map(m => `<button type="button" onclick="addMed('${m.id}')" class="w-full p-3.5 bg-gray-50 rounded-xl flex justify-between font-bold text-sm"><span>${escapeHtml(m.name)}</span><span>+</span></button>`)
        .join('');
};
window.addMed = (id) => {
    const m = appState.medications.find(x => x.id === id);
    if (m) currentMedications.push({ medicationId: m.id, name: m.name, unit: m.unit || 'ampola', qty: m.defaultQty || 1 });
    closeModal('modal-add-medication');
    renderApplicationTab();
};

window.openAddMaterialModal = () => { renderAddMaterialModalList(); openModal('modal-add-material'); };
window.renderAddMaterialModalList = () => {
    const t = (document.getElementById('search-material-modal').value || '').toLowerCase();
    document.getElementById('modal-materials-list').innerHTML = appState.materials
        .filter(m => m.name.toLowerCase().includes(t))
        .map(m => `<button type="button" onclick="addMat('${m.id}')" class="w-full p-3.5 bg-gray-50 rounded-xl flex justify-between font-bold text-sm"><span>${escapeHtml(m.name)}</span><span>+</span></button>`)
        .join('');
};
window.addMat = (id) => {
    const m = appState.materials.find(x => x.id === id);
    if (m) currentMaterials.push({ materialId: m.id, name: m.name, unit: m.unit || 'un', qty: m.defaultQty || 1 });
    closeModal('modal-add-material');
    renderApplicationTab();
};

window.clearSyringe = (notify) => {
    selectedProtocolIds = [];
    currentSyringe = [];
    currentMedications = [];
    currentMaterials = [];
    document.getElementById('app-notes').value = '';
    window.clearSignaturePad();
    if (notify) {
        document.getElementById('app-patient').value = '';
        showToast('Ficha limpa.');
    }
    renderApplicationTab();
};

window.saveApplication = async (sendWa) => {
    const patient = toTitleCase(document.getElementById('app-patient').value);
    if (!patient) { showToast('Informe o paciente.'); return; }
    if (!currentSyringe.length && !currentMedications.length) { showToast('Adicione ativo ou medicação.'); return; }

    const isUpdating = Boolean(editingApplicationId);
    const id = editingApplicationId || `app-${Date.now()}`;
    const names = selectedProtocolIds.map(pid => appState.protocols.find(p => p.id === pid)?.name).filter(Boolean);
    const rec = {
        id,
        date: document.getElementById('app-date').value || todayISO(),
        unit: appState.currentUnit,
        professional: document.getElementById('app-professional').value,
        patient,
        protocolIds: [...selectedProtocolIds],
        procedureName: names.length ? names.join(' + ') : 'Mesoterapia Personalizada',
        notes: document.getElementById('app-notes').value.trim(),
        signature: hasSignature ? (savedSignatureDataUrl || sigCanvas.toDataURL('image/jpeg', 0.55)) : null,
        items: structuredClone(currentSyringe),
        medications: structuredClone(currentMedications),
        materials: structuredClone(currentMaterials)
    };

    await setDoc(doc(db, 'applications', id), rec);
    const idx = appState.applications.findIndex(a => a.id === id);
    if (idx >= 0) appState.applications[idx] = rec;
    else appState.applications.unshift(rec);

    showToast(isUpdating ? 'Registro atualizado!' : 'Salvo no Firestore!');
    if (sendWa) sendSessionWhatsapp(rec);

    editingApplicationId = null;
    updateEditModeBanner();
    window.clearSyringe(true);
};

// =========================================================
// WHATSAPP (SEM ÍCONES, PROTOCOLO ACIMA DE ATIVOS)
// =========================================================
function sendSessionWhatsapp(rec) {
    const totalMl = (rec.items || []).filter(i => i.unit === 'ml').reduce((s, i) => s + (parseFloat(i.qty) || 0), 0);
    const itemsLines = (rec.items || []).map(i => `- ${i.name}: *${formatDecimalBR(i.qty)} ${i.unit}*`).join('\n');
    const medsLines = (rec.medications || []).map(m => `- ${m.name}: *${m.qty} ${m.unit}*`).join('\n');
    const matLines = (rec.materials || []).map(m => `- ${m.name}: *${m.qty} ${m.unit}*`).join('\n');

    const msg = [
        '*TRICOMASTER - BAIXA DE ESTOQUE*',
        '━━━━━━━━━━━━━━━━━━━━',
        `*Unidade:* ${rec.unit}`,
        `*Data:* ${formatDateBR(rec.date)}`,
        `*Paciente:* ${rec.patient}`,
        `*Profissional:* ${rec.professional}`,
        `*Assinatura do Paciente:* ${rec.signature ? 'Registrada digitalmente' : 'Pendente'}`,
        '',
        `*Protocolo(s):* ${rec.procedureName}`,
        itemsLines ? '*ATIVOS UTILIZADOS:*' : null,
        itemsLines || null,
        medsLines ? '\n*MEDICAÇÕES UTILIZADAS:*\n' + medsLines : null,
        matLines ? '\n*MATERIAIS UTILIZADOS:*\n' + matLines : null,
        '',
        `*Total Seringa (ml):* ${formatDecimalBR(totalMl)} ml`,
        rec.notes ? `*Obs:* ${rec.notes}` : null,
        '━━━━━━━━━━━━━━━━━━━━'
    ].filter(Boolean).join('\n');

    const phone = (appState.whatsappPhone || '').replace(/\D/g, '');
    window.open(
        phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`,
        '_blank'
    );
}

window.resendWhatsappById = (id) => {
    const rec = appState.applications.find(a => a.id === id);
    if (rec) sendSessionWhatsapp(rec);
};

// =========================================================
// ABA 2: DASHBOARD & EDIÇÃO
// =========================================================
function renderDashboard() {
    const month = document.getElementById('dash-filter-month').value || monthISO();
    const unit = document.getElementById('dash-filter-unit').value || 'Todas';
    const search = (document.getElementById('dash-search-patient').value || '').toLowerCase();
    const filtered = appState.applications.filter(a =>
        (a.date || '').startsWith(month) &&
        (unit === 'Todas' || a.unit === unit) &&
        (!search || (a.patient || '').toLowerCase().includes(search))
    );

    document.getElementById('kpi-sessions').textContent = filtered.length;
    const ml = filtered.reduce((s, a) => s + (a.items || []).filter(i => i.unit === 'ml').reduce((x, i) => x + (parseFloat(i.qty) || 0), 0), 0);
    document.getElementById('kpi-volume').textContent = formatDecimalBR(ml);

    const map = {};
    filtered.forEach(a => (a.items || []).forEach(i => {
        map[i.name] = (map[i.name] || 0) + (parseFloat(i.qty) || 0);
    }));
    document.getElementById('dash-actives-summary').innerHTML = Object.entries(map)
        .map(([k, v]) => `<div class="flex justify-between text-sm font-bold"><span>${escapeHtml(k)}</span><span>${formatDecimalBR(v)} ml</span></div>`)
        .join('') || '<p class="text-xs text-gray-400">Sem dados.</p>';

    const listEl = document.getElementById('dash-applications-list');
    if (!filtered.length) {
        listEl.innerHTML = `<div class="bg-white rounded-2xl p-6 text-center text-xs text-gray-400 border">Nenhuma aplicação encontrada no período.</div>`;
        return;
    }

    listEl.innerHTML = filtered.map(a => `
        <div class="bg-white rounded-2xl p-4 border space-y-2.5">
            <div class="flex justify-between items-start gap-2">
                <div>
                    <span class="font-extrabold text-sm">${escapeHtml(a.patient)}</span>
                    <p class="text-xs text-gray-500">${escapeHtml(a.procedureName)} · ${escapeHtml(a.unit)}</p>
                </div>
                <span class="text-xs font-bold text-[#013425] shrink-0">${formatDateBR(a.date)}</span>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                <button type="button" onclick="openReceipt('${escapeHtml(a.id)}')" class="h-10 bg-[#f5efe2] text-[#013425] rounded-xl text-xs font-bold">Assinatura</button>
                <button type="button" onclick="resendWhatsappById('${escapeHtml(a.id)}')" class="h-10 bg-green-50 text-green-700 rounded-xl text-xs font-bold">WhatsApp</button>
                <button type="button" onclick="editApplication('${escapeHtml(a.id)}')" class="h-10 bg-gray-100 text-gray-800 rounded-xl text-xs font-bold">Editar</button>
                <button type="button" onclick="deleteApp('${escapeHtml(a.id)}')" class="h-10 bg-red-50 text-red-600 rounded-xl text-xs font-bold">Excluir</button>
            </div>
        </div>`).join('');
}

window.editApplication = (id) => {
    const rec = appState.applications.find(a => a.id === id);
    if (!rec) return;

    editingApplicationId = rec.id;
    window.setGlobalUnit(rec.unit || 'Tatuapé');
    window.switchTab('aplicacao');

    document.getElementById('app-patient').value = rec.patient || '';
    document.getElementById('app-professional').value = rec.professional || appState.professionals[0] || '';
    document.getElementById('app-date').value = rec.date || todayISO();
    document.getElementById('app-notes').value = rec.notes || '';

    currentSyringe = structuredClone(rec.items || []);
    currentMedications = structuredClone(rec.medications || []);
    currentMaterials = structuredClone(rec.materials || []);
    selectedProtocolIds = Array.isArray(rec.protocolIds) ? [...rec.protocolIds] : [];

    renderApplicationTab();
    window.clearSignaturePad();
    if (rec.signature) {
        requestAnimationFrame(() => drawSavedSignatureOnCanvas(rec.signature));
    }
    showToast(`Editando ${rec.patient}`);
};

window.openReceipt = (id) => {
    const rec = appState.applications.find(a => a.id === id);
    if (!rec) return;
    document.getElementById('receipt-content').innerHTML = `
        <p><b>Paciente:</b> ${escapeHtml(rec.patient)}</p>
        <p><b>Data:</b> ${formatDateBR(rec.date)} · <b>Unidade:</b> ${escapeHtml(rec.unit)}</p>
        <p><b>Protocolo(s):</b> ${escapeHtml(rec.procedureName)}</p>
        ${rec.signature
            ? `<img src="${rec.signature}" class="max-h-40 mx-auto border rounded-xl p-2">`
            : '<p class="text-amber-700 text-xs">Sem assinatura.</p>'}`;
    openModal('modal-signature-receipt');
};

window.deleteApp = async (id) => {
    await deleteDoc(doc(db, 'applications', id));
    appState.applications = appState.applications.filter(a => a.id !== id);
    renderDashboard();
    showToast('Excluído.');
};

// =========================================================
// ABA 3: CONFIGURAÇÕES & EXPORTAÇÕES
// =========================================================
let editingConfigState = { group: null, id: null };

function renderConfigItemRow(group, item, subtitle) {
    return `
        <div class="flex items-center justify-between gap-2 p-3 bg-gray-50 rounded-xl border border-gray-100">
            <div class="min-w-0 flex-1">
                <p class="text-xs font-extrabold text-[#013425] truncate">${escapeHtml(item.name)}</p>
                ${subtitle ? `<p class="text-[11px] text-gray-500 truncate">${escapeHtml(subtitle)}</p>` : ''}
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" onclick="editConfigItem('${group}', '${escapeHtml(item.id)}')"
                    class="px-2.5 h-8 rounded-lg bg-[#f5efe2] text-[#013425] text-[11px] font-bold">
                    Editar
                </button>
                <button type="button" onclick="deleteConfigItem('${group}', '${escapeHtml(item.id)}')"
                    class="px-2.5 h-8 rounded-lg bg-red-50 text-red-600 text-[11px] font-bold">
                    Apagar
                </button>
            </div>
        </div>
    `;
}

function renderConfig() {
    document.getElementById('config-whatsapp-phone').value = appState.whatsappPhone || '';

    document.getElementById('config-protocols-list').innerHTML = appState.protocols.map(p => {
        const resumo = (p.items || []).map(it => {
            const act = appState.actives.find(a => a.id === it.activeId);
            return act ? `${act.name}:${it.qty}` : '';
        }).filter(Boolean).join(', ');
        return renderConfigItemRow('protocols', p, resumo || 'Sem ativos vinculados');
    }).join('');

    document.getElementById('config-actives-list').innerHTML = appState.actives.map(a =>
        renderConfigItemRow('actives', a, `Padrão: ${a.defaultQty ?? 1} ${a.unit || 'ml'} · Passo: ${a.step ?? 0.5}`)
    ).join('');

    document.getElementById('config-medications-list').innerHTML = appState.medications.map(m =>
        renderConfigItemRow('medications', m, `Padrão: ${m.defaultQty ?? 1} ${m.unit || 'ampola'}`)
    ).join('');

    document.getElementById('config-materials-list').innerHTML = appState.materials.map(m =>
        renderConfigItemRow('materials', m, `Padrão: ${m.defaultQty ?? 1} ${m.unit || 'un'}`)
    ).join('');

    document.getElementById('config-professionals-list').innerHTML = appState.professionals.map((p, idx) => `
        <span class="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 rounded-xl text-xs font-bold">
            ${escapeHtml(p)}
            <button type="button" onclick="deleteProfessional(${idx})" class="text-red-600 font-extrabold" title="Apagar">✕</button>
        </span>
    `).join('');
}

window.editConfigItem = (group, id) => {
    const item = (appState[group] || []).find(x => x.id === id);
    if (!item) return;
    editingConfigState = { group, id };

    if (group === 'protocols') {
        const textoAtivos = (item.items || []).map(it => {
            const act = appState.actives.find(a => a.id === it.activeId);
            return act ? `${act.name}:${it.qty}` : '';
        }).filter(Boolean).join(', ');
        document.getElementById('cfg-prot-name').value = item.name || '';
        document.getElementById('cfg-prot-items').value = textoAtivos;
        openModal('modal-cfg-protocol');
    } else if (group === 'actives') {
        document.getElementById('cfg-act-name').value = item.name || '';
        document.getElementById('cfg-act-qty').value = item.defaultQty ?? 1.0;
        document.getElementById('cfg-act-step').value = item.step ?? 0.5;
        openModal('modal-cfg-active');
    } else if (group === 'medications') {
        document.getElementById('cfg-med-name').value = item.name || '';
        document.getElementById('cfg-med-unit').value = item.unit || 'ampola';
        document.getElementById('cfg-med-qty').value = item.defaultQty ?? 1;
        openModal('modal-cfg-medication');
    } else if (group === 'materials') {
        document.getElementById('cfg-mat-name').value = item.name || '';
        document.getElementById('cfg-mat-unit').value = item.unit || 'un';
        document.getElementById('cfg-mat-qty').value = item.defaultQty ?? 1;
        openModal('modal-cfg-material');
    }
};

window.deleteConfigItem = async (group, id) => {
    if (!confirm('Deseja realmente apagar este item?')) return;
    appState[group] = (appState[group] || []).filter(item => item.id !== id);
    if (group === 'protocols') {
        selectedProtocolIds = selectedProtocolIds.filter(pid => pid !== id);
    }
    await saveConfigDoc();
    renderConfig();
    renderApplicationTab();
    showToast('Item apagado!');
};

window.deleteProfessional = async (idx) => {
    if (!confirm('Deseja realmente apagar este profissional?')) return;
    appState.professionals.splice(idx, 1);
    await saveConfigDoc();
    renderConfig();
    renderApplicationTab();
    showToast('Profissional apagado!');
};

// --- MODAIS DE CADASTRO / EDIÇÃO EM CONFIGURAÇÕES ---
window.openProtocolFormModal = () => {
    editingConfigState = { group: null, id: null };
    document.getElementById('cfg-prot-name').value = '';
    document.getElementById('cfg-prot-items').value = '';
    openModal('modal-cfg-protocol');
};

window.saveNewProtocol = async () => {
    const name = toTitleCase(document.getElementById('cfg-prot-name').value);
    if (!name) { showToast('Informe o nome do protocolo.'); return; }
    const rawItems = (document.getElementById('cfg-prot-items').value || '').split(',').map(s => s.trim()).filter(Boolean);
    const items = rawItems.map(part => {
        const [label, qtyStr] = part.split(':').map(s => s.trim());
        const qty = parseFloat((qtyStr || '1').replace(',', '.')) || 1;
        const found = appState.actives.find(a => a.name.toLowerCase().includes((label || '').toLowerCase()));
        return found ? { activeId: found.id, qty } : null;
    }).filter(Boolean);

    if (editingConfigState.group === 'protocols' && editingConfigState.id) {
        const idx = appState.protocols.findIndex(p => p.id === editingConfigState.id);
        if (idx >= 0) {
            appState.protocols[idx] = { ...appState.protocols[idx], name, items };
        }
    } else {
        appState.protocols.push({
            id: `prot-${Date.now()}`,
            name,
            icon: 'sparkles',
            items,
            medications: [],
            materials: []
        });
    }

    editingConfigState = { group: null, id: null };
    await saveConfigDoc();
    closeModal('modal-cfg-protocol');
    renderConfig();
    renderApplicationTab();
    showToast('Protocolo salvo no Firestore!');
};

window.openActiveFormModal = () => {
    editingConfigState = { group: null, id: null };
    document.getElementById('cfg-act-name').value = '';
    document.getElementById('cfg-act-qty').value = '1.0';
    document.getElementById('cfg-act-step').value = '0.5';
    openModal('modal-cfg-active');
};

window.saveNewActive = async () => {
    const name = toTitleCase(document.getElementById('cfg-act-name').value);
    if (!name) { showToast('Informe o nome do ativo.'); return; }
    const defaultQty = parseFloat(document.getElementById('cfg-act-qty').value) || 1;
    const step = parseFloat(document.getElementById('cfg-act-step').value) || 0.5;

    if (editingConfigState.group === 'actives' && editingConfigState.id) {
        const idx = appState.actives.findIndex(a => a.id === editingConfigState.id);
        if (idx >= 0) {
            appState.actives[idx] = { ...appState.actives[idx], name, defaultQty, step };
        }
    } else {
        appState.actives.push({ id: `act-${Date.now()}`, name, unit: 'ml', step, defaultQty });
    }

    editingConfigState = { group: null, id: null };
    await saveConfigDoc();
    closeModal('modal-cfg-active');
    renderConfig();
    showToast('Ativo salvo no Firestore!');
};

window.openMedicationFormModal = () => {
    editingConfigState = { group: null, id: null };
    document.getElementById('cfg-med-name').value = '';
    document.getElementById('cfg-med-unit').value = 'ampola';
    document.getElementById('cfg-med-qty').value = '1';
    openModal('modal-cfg-medication');
};

window.saveNewMedication = async () => {
    const name = toTitleCase(document.getElementById('cfg-med-name').value);
    if (!name) { showToast('Informe o nome da medicação.'); return; }
    const unit = (document.getElementById('cfg-med-unit').value || 'ampola').trim();
    const defaultQty = parseFloat(document.getElementById('cfg-med-qty').value) || 1;

    if (editingConfigState.group === 'medications' && editingConfigState.id) {
        const idx = appState.medications.findIndex(m => m.id === editingConfigState.id);
        if (idx >= 0) {
            appState.medications[idx] = { ...appState.medications[idx], name, unit, defaultQty };
        }
    } else {
        appState.medications.push({ id: `med-${Date.now()}`, name, unit, defaultQty });
    }

    editingConfigState = { group: null, id: null };
    await saveConfigDoc();
    closeModal('modal-cfg-medication');
    renderConfig();
    showToast('Medicação salva no Firestore!');
};

window.openMaterialFormModal = () => {
    editingConfigState = { group: null, id: null };
    document.getElementById('cfg-mat-name').value = '';
    document.getElementById('cfg-mat-unit').value = 'un';
    document.getElementById('cfg-mat-qty').value = '1';
    openModal('modal-cfg-material');
};

window.saveNewMaterial = async () => {
    const name = toTitleCase(document.getElementById('cfg-mat-name').value);
    if (!name) { showToast('Informe o nome do material.'); return; }
    const unit = (document.getElementById('cfg-mat-unit').value || 'un').trim();
    const defaultQty = parseFloat(document.getElementById('cfg-mat-qty').value) || 1;

    if (editingConfigState.group === 'materials' && editingConfigState.id) {
        const idx = appState.materials.findIndex(m => m.id === editingConfigState.id);
        if (idx >= 0) {
            appState.materials[idx] = { ...appState.materials[idx], name, unit, defaultQty };
        }
    } else {
        appState.materials.push({ id: `mat-${Date.now()}`, name, unit, defaultQty });
    }

    editingConfigState = { group: null, id: null };
    await saveConfigDoc();
    closeModal('modal-cfg-material');
    renderConfig();
    showToast('Material salvo no Firestore!');
};


window.saveWhatsappPhone = async () => {
    appState.whatsappPhone = document.getElementById('config-whatsapp-phone').value.replace(/\D/g, '');
    await saveConfigDoc();
    showToast('Salvo!');
};

window.addProfessional = async () => {
    const input = document.getElementById('config-new-prof');
    const n = toTitleCase(input.value);
    if (n) {
        appState.professionals.push(n);
        input.value = '';
        await saveConfigDoc();
        renderConfig();
        showToast('Profissional adicionado!');
    }
};

window.sendMonthlyWhatsapp = () => {
    const month = document.getElementById('dash-filter-month')?.value || monthISO();
    const unit = document.getElementById('dash-filter-unit')?.value || 'Todas';
    const filtered = appState.applications.filter(a => (a.date || '').startsWith(month) && (unit === 'Todas' || a.unit === unit));
    if (!filtered.length) { showToast('Sem sessões no período.'); return; }

    const map = {};
    filtered.forEach(a => (a.items || []).forEach(i => {
        map[i.name] = (map[i.name] || 0) + (parseFloat(i.qty) || 0);
    }));
    const lines = Object.entries(map).map(([k, v]) => `- ${k}: *${formatDecimalBR(v)} ml*`).join('\n');
    const msg = [
        '*TRICOMASTER - CONSOLIDADO MENSAL*',
        `*Período:* ${month} · *Unidade:* ${unit}`,
        `*Sessões:* ${filtered.length}`,
        '',
        '*ATIVOS:*',
        lines || 'Nenhum'
    ].join('\n');

    const phone = (appState.whatsappPhone || '').replace(/\D/g, '');
    window.open(
        phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`,
        '_blank'
    );
};

window.exportMonthlyExcel = () => {
    const rows = appState.applications.map(a => ({
        Data: formatDateBR(a.date),
        Unidade: a.unit,
        Paciente: a.patient,
        Profissional: a.professional,
        Protocolo: a.procedureName,
        Assinatura: a.signature ? 'Sim' : 'Não'
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Aplicacoes');
    XLSX.writeFile(wb, `TricoMaster_Mesoterapia_${monthISO()}.xlsx`);
};

window.exportBackupJSON = () => {
    const b = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = `backup_tricomaster_${todayISO()}.json`;
    a.click();
};

window.importBackupJSON = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const data = JSON.parse(await file.text());
    appState = { ...appState, ...data };
    await saveConfigDoc();
    renderConfig();
    showToast('Backup restaurado!');
};

window.openModal = (id) => {
    const el = document.getElementById(id);
    el.classList.remove('hidden');
    el.classList.add('flex');
};
window.closeModal = (id) => {
    const el = document.getElementById(id);
    el.classList.add('hidden');
    el.classList.remove('flex');
};

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
