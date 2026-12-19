// =====================================================================
// UniManager – Frontend (JavaScript sans framework)
// Le site appelle l'API Node.js/Express, qui interroge MongoDB.
// =====================================================================

const app = document.getElementById("app");
let META = { filieres: {}, niveaux: [1, 2, 3, 4, 5], semestres: [], annee: "", jours: [], creneaux: [], typesSalle: [] };
let charts = [];
const GRADES = ["Professeur de l'enseignement supérieur", "Professeur habilité", "Professeur assistant", "Professeur vacataire"];
const PALETTE = ["#13294b", "#7b1e2b", "#b38b4d", "#4a7c8c", "#6c5b7b", "#1f7a4d"];

// =====================================================================
// Outils
// =====================================================================
async function api(url, options = {}) {
  const res = await fetch(url, {
    method: options.method || "GET",
    headers: { "Content-Type": "application/json" },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.erreur || `Erreur ${res.status}`);
  return data;
}

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const enc = encodeURIComponent;
const fmt = (n, d = 2) => (n === null || n === undefined || isNaN(n) ? "—" : Number(n).toFixed(d).replace(".", ","));
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" }) : "—");
const isoDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const age = (d) => (d ? Math.floor((Date.now() - new Date(d)) / 31557600000) : null);
const initiales = (p, n) => ((p || "?")[0] + (n || "?")[0]).toUpperCase();
const nomFiliere = (code) => META.filieres[code] || code;

function toast(msg, type = "ok") {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className = `toast ${type}`;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add("hidden"), 3200);
}

function couleur(m) { return m >= 14 ? "#1f7a4d" : m >= 10 ? "#a86b12" : "#a4262c"; }
function classeNote(m) { return m >= 14 ? "b-green" : m >= 10 ? "b-orange" : "b-red"; }
function badgeNote(m) {
  if (m === null || m === undefined) return `<span class="badge b-navy">—</span>`;
  return `<span class="badge ${classeNote(m)}">${fmt(m)}</span>`;
}
function mention(m) {
  if (m === null || m === undefined) return "—";
  if (m >= 16) return "Très bien";
  if (m >= 14) return "Bien";
  if (m >= 12) return "Assez bien";
  if (m >= 10) return "Passable";
  return "Ajourné";
}
function badgeMention(m) { return `<span class="badge ${m >= 10 ? (m >= 14 ? "b-green" : "b-or") : "b-red"}">${mention(m)}</span>`; }
function barre(valeur, max = 20) {
  const pct = Math.max(0, Math.min(100, ((valeur || 0) / max) * 100));
  return `<div class="bar"><div style="width:${pct}%;background:${couleur(max === 100 ? valeur / 5 : valeur)}"></div></div>`;
}
function decision(e) {
  if (e.moyenne === null || e.moyenne === undefined) return "En attente";
  if (e.moyenne >= 10 && e.creditsValides === e.creditsTotal) return "Admis(e)";
  if (e.moyenne >= 10) return "Admis(e) avec dettes";
  return "Ajourné(e)";
}
// Coloration du JSON affiché
function jsonHtml(obj) {
  return esc(JSON.stringify(obj, null, 2))
    .replace(/(&quot;[^&]*?&quot;)(\s*:)/g, '<span class="k">$1</span>$2')
    .replace(/(:\s*)(&quot;.*?&quot;)/g, '$1<span class="s">$2</span>')
    .replace(/(:\s*)(-?\d+\.?\d*)/g, '$1<span class="n">$2</span>');
}
function optionsFilieres(sel, vide = "Toutes les filières") {
  return (vide ? `<option value="">${vide}</option>` : "") +
    Object.entries(META.filieres).map(([c, n]) => `<option value="${c}" ${sel === c ? "selected" : ""}>${c} – ${esc(n)}</option>`).join("");
}
function optionsListe(liste, sel, vide) {
  return (vide ? `<option value="">${vide}</option>` : "") +
    liste.map((x) => `<option value="${esc(x)}" ${String(sel) === String(x) ? "selected" : ""}>${esc(x)}</option>`).join("");
}
function telechargerCSV(nomFichier, lignes) {
  const csv = "\ufeff" + lignes.map((l) => l.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = nomFichier;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- Fenêtre modale ----------
const modal = document.getElementById("modal");
function openModal(titre, html) {
  document.getElementById("modal-title").textContent = titre;
  document.getElementById("modal-body").innerHTML = html;
  modal.classList.remove("hidden");
  const premier = modal.querySelector("input:not([disabled]), select");
  if (premier) premier.focus();
}
function closeModal() { modal.classList.add("hidden"); }
document.getElementById("modal-close").onclick = closeModal;
modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

function confirmer(message, onOk, libelle = "Supprimer") {
  openModal("Confirmation", `
    <p style="margin-bottom:6px">${message}</p>
    <div class="form-actions">
      <button class="btn btn-light" id="c-non">Annuler</button>
      <button class="btn btn-danger" id="c-oui">${libelle}</button>
    </div>`);
  document.getElementById("c-non").onclick = closeModal;
  document.getElementById("c-oui").onclick = async () => { closeModal(); await onOk(); };
}

// Formulaire générique : envoie les données, ferme, notifie, rafraîchit
function brancherFormulaire(id, envoyer, messageOk, apres) {
  document.getElementById(id).onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const data = Object.fromEntries(fd);
    if (fd.has("filieres")) data.filieres = fd.getAll("filieres");
    if (fd.has("groupes")) data.groupes = fd.getAll("groupes");
    const bouton = ev.target.querySelector("button[type=submit]");
    bouton.disabled = true;
    try {
      const r = await envoyer(data);
      closeModal();
      toast(messageOk);
      apres(r);
    } catch (err) {
      toast(err.message, "err");
      bouton.disabled = false;
    }
  };
}

function graphique(id, config) {
  if (!window.Chart) {
    const el = document.getElementById(id);
    if (el) el.parentElement.innerHTML = `<p class="empty">Graphique indisponible (connexion internet requise pour Chart.js).</p>`;
    return;
  }
  charts.push(new Chart(document.getElementById(id), config));
}

// =====================================================================
// Navigation
// =====================================================================
const pages = {
  dashboard: { titre: "Tableau de bord", menu: "dashboard", rendu: pageDashboard },
  etudiants: { titre: "Étudiants", menu: "etudiants", rendu: pageEtudiants },
  etudiant: { titre: "Fiche étudiant", menu: "etudiants", parent: ["Étudiants", "#etudiants"], rendu: pageEtudiant },
  releve: { titre: "Relevé de notes", menu: "etudiants", parent: ["Étudiants", "#etudiants"], rendu: pageReleve },
  cours: { titre: "Cours", menu: "cours", rendu: (p) => (p ? pageCoursDetail(p) : pageCours()) },
  enseignants: { titre: "Enseignants", menu: "enseignants", rendu: pageEnseignants },
  enseignant: { titre: "Fiche enseignant", menu: "enseignants", parent: ["Enseignants", "#enseignants"], rendu: pageEnseignant },
  classement: { titre: "Classement des étudiants", menu: "classement", rendu: pageClassement },
  emploi: { titre: "Emploi du temps", menu: "emploi", rendu: pageEmploi },
  groupes: { titre: "Groupes", menu: "groupes", rendu: pageGroupes },
  salles: { titre: "Salles", menu: "salles", rendu: pageSalles }
};

async function router() {
  const [nom, param] = (location.hash.slice(1) || "dashboard").split("/");
  const page = pages[nom] || pages.dashboard;
  const titre = nom === "cours" && param ? "Fiche cours" : page.titre;
  const parent = nom === "cours" && param ? ["Cours", "#cours"] : page.parent;
  document.getElementById("page-title").textContent = titre;
  document.getElementById("breadcrumb").innerHTML = `<a href="#dashboard">UniManager</a>` +
    (parent ? ` › <a href="${parent[1]}">${parent[0]}</a>` : "") + ` › ${esc(titre)}`;
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("active", a.dataset.page === page.menu));
  charts.forEach((c) => c.destroy());
  charts = [];
  closeModal();
  app.innerHTML = `<p class="empty">Chargement…</p>`;
  window.scrollTo(0, 0);
  try {
    await page.rendu(param ? decodeURIComponent(param) : undefined);
  } catch (err) {
    app.innerHTML = `<div class="card empty">❌ ${esc(err.message)}<br><small>Vérifie que le serveur Node.js et MongoDB sont lancés.</small></div>`;
  }
}

async function demarrer() {
  document.getElementById("today").textContent = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  try { META = await api("/api/meta"); } catch { /* la page affichera l'erreur */ }
  document.getElementById("annee").textContent = `Année universitaire ${META.annee.replace("-", "–")}`;
  if (window.Chart) {
    Chart.defaults.font.family = '"Source Sans 3", "Segoe UI", sans-serif';
    Chart.defaults.color = "#6b6f7b";
    Chart.defaults.maintainAspectRatio = false;
  }
  window.addEventListener("hashchange", router);
  router();
}
demarrer();

// =====================================================================
// TABLEAU DE BORD
// =====================================================================
async function pageDashboard() {
  const filiere = sessionStorage.getItem("dash-filiere") || "";
  const s = await api("/api/stats" + (filiere ? `?filiere=${enc(filiere)}` : ""));
  const difficulte = s.classement.filter((e) => e.moyenne < 10).slice(-6).reverse();
  const labelsDistrib = { 0: "0–6", 6: "6–8", 8: "8–10", 10: "10–12", 12: "12–14", 14: "14–16", 16: "16–20" };

  app.innerHTML = `
    <div class="hero">
      <div>
        <h2>Année universitaire ${esc(META.annee.replace("-", "–"))}</h2>
        <p>${filiere ? esc(nomFiliere(filiere)) : "Vue d'ensemble de toutes les filières"} · ${s.nbEtudiants} étudiants inscrits</p>
      </div>
      <div class="hero-filter"><select id="dash-filiere">${optionsFilieres(filiere)}</select></div>
    </div>

    <div class="grid grid-kpi">
      ${kpi("Étudiants", s.nbEtudiants, "inscrits cette année", "navy")}
      ${kpi("Enseignants", s.nbEnseignants, "corps professoral", "")}
      ${kpi("Cours", s.nbCours, "unités d'enseignement", "")}
      ${kpi("Moyenne générale", fmt(s.moyenneGenerale), "pondérée par les crédits", "bordeaux")}
      ${kpi("Taux de réussite", s.tauxReussite + " %", "moyenne ≥ 10/20", "green")}
    </div>

    <div class="grid grid-2">
      <div class="card">
        <div class="card-title"><h3>Répartition des moyennes</h3><small>nombre d'étudiants par tranche</small></div>
        <div class="chart-box"><canvas id="ch-distrib"></canvas></div>
      </div>
      <div class="card">
        <div class="card-title"><h3>${filiere ? "Moyenne par niveau" : "Moyenne par filière"}</h3><small>sur 20</small></div>
        <div class="chart-box"><canvas id="ch-filiere"></canvas></div>
      </div>
    </div>

    <div class="grid grid-2">
      <div class="card">
        <div class="card-title"><h3>Réussite par cours</h3><small>${s.parCours.length} cours</small></div>
        <div class="table-wrap" style="max-height:360px;overflow-y:auto">
        <table>
          <thead><tr><th>Cours</th><th class="num">Inscrits</th><th class="num">Moyenne</th><th>Réussite</th></tr></thead>
          <tbody>
          ${s.parCours.map((c) => `
            <tr><td><a href="#cours/${enc(c._id)}" class="code">${esc(c._id)}</a></td>
            <td class="num">${c.inscrits}</td><td class="num">${badgeNote(c.moyenne)}</td>
            <td><span class="bar-inline">${barre(c.tauxReussite, 100)}</span>${c.tauxReussite} %</td></tr>`).join("")}
          </tbody>
        </table></div>
      </div>
      <div class="card">
        <div class="card-title"><h3>Major de promotion</h3><a href="#classement" class="muted">Classement complet →</a></div>
        <table><tbody>
          ${s.classement.slice(0, 5).map((e, i) => `
            <tr><td class="rank">${i + 1}<sup>${i ? "e" : "er"}</sup></td>
            <td><a href="#etudiant/${enc(e._id)}">${esc(e.prenom)} ${esc(e.nom)}</a><br><small class="muted">${esc(e.filiere)} · niveau ${e.niveau}</small></td>
            <td class="num">${badgeNote(e.moyenne)}</td></tr>`).join("")}
        </tbody></table>
        <div class="card-title" style="margin-top:22px"><h3>Étudiants en difficulté</h3><small>moyenne &lt; 10</small></div>
        ${difficulte.length ? `<table><tbody>
          ${difficulte.map((e) => `
            <tr><td><a href="#etudiant/${enc(e._id)}">${esc(e.prenom)} ${esc(e.nom)}</a><br><small class="muted">${esc(e.filiere)} · niveau ${e.niveau}</small></td>
            <td class="num">${badgeNote(e.moyenne)}</td></tr>`).join("")}
        </tbody></table>` : `<p class="empty">Aucun étudiant en difficulté 🎉</p>`}
      </div>
    </div>`;

  document.getElementById("dash-filiere").onchange = (e) => { sessionStorage.setItem("dash-filiere", e.target.value); router(); };

  graphique("ch-distrib", {
    type: "bar",
    data: {
      labels: s.distribution.map((d) => labelsDistrib[d._id] || d._id),
      datasets: [{ data: s.distribution.map((d) => d.nb), borderRadius: 4,
        backgroundColor: s.distribution.map((d) => (d._id < 10 ? "#a4262c" : d._id < 14 ? "#b38b4d" : "#13294b")) }]
    },
    options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });
  const serie = filiere ? s.parNiveau.map((n) => ({ label: `Niveau ${n._id}`, v: n.moyenne })) : s.parFiliere.map((f) => ({ label: f._id, v: f.moyenne }));
  graphique("ch-filiere", {
    type: "bar",
    data: { labels: serie.map((x) => x.label),
      datasets: [{ data: serie.map((x) => x.v), backgroundColor: PALETTE, borderRadius: 4, maxBarThickness: 70 }] },
    options: { plugins: { legend: { display: false } }, scales: { y: { min: 0, max: 20 } } }
  });
}

function kpi(label, valeur, sous, classe) {
  return `<div class="card kpi ${classe}"><div class="kpi-label">${label}</div><div class="kpi-value">${valeur}</div><div class="kpi-sub">${sous}</div></div>`;
}

// =====================================================================
// ÉTUDIANTS – liste
// =====================================================================
async function pageEtudiants() {
  const f = JSON.parse(sessionStorage.getItem("filtres-etu") || "{}");
  app.innerHTML = `
    <div class="toolbar">
      <input type="search" id="search" placeholder="Rechercher : nom, matricule, ville, email…" value="${esc(f.search)}">
      <select id="filiere">${optionsFilieres(f.filiere)}</select>
      <select id="niveau">${optionsListe(META.niveaux, f.niveau, "Tous les niveaux")}</select>
      <select id="tri">
        <option value="nom">Tri : nom (A → Z)</option>
        <option value="moy-desc" ${f.tri === "moy-desc" ? "selected" : ""}>Tri : meilleure moyenne</option>
        <option value="moy-asc" ${f.tri === "moy-asc" ? "selected" : ""}>Tri : moyenne la plus basse</option>
      </select>
      <div class="spacer"></div>
      <button class="btn btn-light" id="export">⬇ Export CSV</button>
      <button class="btn btn-or" id="add">＋ Nouvel étudiant</button>
    </div>
    <div class="card table-wrap" id="liste"></div>`;

  let etudiants = [];
  let page = 1;
  const PAR_PAGE = 15;

  const afficher = () => {
    const tri = document.getElementById("tri").value;
    const liste = [...etudiants];
    if (tri === "moy-desc") liste.sort((a, b) => (b.moyenne ?? -1) - (a.moyenne ?? -1));
    if (tri === "moy-asc") liste.sort((a, b) => (a.moyenne ?? 99) - (b.moyenne ?? 99));
    const nbPages = Math.max(1, Math.ceil(liste.length / PAR_PAGE));
    page = Math.min(page, nbPages);
    const vue = liste.slice((page - 1) * PAR_PAGE, page * PAR_PAGE);
    const zone = document.getElementById("liste");
    if (!liste.length) { zone.innerHTML = `<p class="empty">Aucun étudiant ne correspond à ces critères.</p>`; return; }
    zone.innerHTML = `
      <div class="card-title"><h3>Liste des étudiants</h3><small>${liste.length} résultat(s)</small></div>
      <table>
        <thead><tr><th>Matricule</th><th>Étudiant</th><th>Filière</th><th class="center">Niveau</th><th>Groupe</th><th>Ville</th><th class="center">Crédits</th><th class="num">Moyenne</th><th>Mention</th><th></th></tr></thead>
        <tbody>
        ${vue.map((e) => `
          <tr>
            <td class="code">${esc(e._id)}</td>
            <td><a href="#etudiant/${enc(e._id)}">${esc(e.nom.toUpperCase())} ${esc(e.prenom)}</a><br><small class="muted">${esc(e.contact?.email)}</small></td>
            <td><span class="badge b-navy" title="${esc(nomFiliere(e.filiere))}">${esc(e.filiere)}</span></td>
            <td class="center">${esc(e.niveau)}</td>
            <td>${e.groupe ? `<a href="#emploi/groupe:${enc(e.groupe)}" title="Emploi du temps">${esc(e.groupe.split("-")[1] || e.groupe)}</a>` : "—"}</td>
            <td>${esc(e.contact?.ville || "—")}</td>
            <td class="center">${e.creditsValides}/${e.creditsTotal}</td>
            <td class="num">${badgeNote(e.moyenne)}</td>
            <td>${e.moyenne != null ? badgeMention(e.moyenne) : ""}</td>
            <td class="actions">
              <button class="btn btn-light btn-sm" data-edit="${esc(e._id)}">Modifier</button>
              <button class="btn btn-danger btn-sm" data-del="${esc(e._id)}">Supprimer</button>
            </td>
          </tr>`).join("")}
        </tbody>
      </table>
      ${nbPages > 1 ? `<div class="pagination">
        ${Array.from({ length: nbPages }, (_, i) => `<button class="btn btn-light btn-sm ${i + 1 === page ? "active" : ""}" data-page="${i + 1}">${i + 1}</button>`).join("")}
      </div>` : ""}`;

    zone.querySelectorAll("[data-page]").forEach((b) => b.onclick = () => { page = Number(b.dataset.page); afficher(); });
    zone.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => formEtudiant(etudiants.find((e) => e._id === b.dataset.edit), charger));
    zone.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => {
      const e = etudiants.find((x) => x._id === b.dataset.del);
      supprimerEtudiant(e, charger);
    });
  };

  const charger = async () => {
    const filtres = {
      search: document.getElementById("search").value.trim(),
      filiere: document.getElementById("filiere").value,
      niveau: document.getElementById("niveau").value,
      tri: document.getElementById("tri").value
    };
    sessionStorage.setItem("filtres-etu", JSON.stringify(filtres));
    const q = new URLSearchParams();
    if (filtres.search) q.set("search", filtres.search);
    if (filtres.filiere) q.set("filiere", filtres.filiere);
    if (filtres.niveau) q.set("niveau", filtres.niveau);
    etudiants = await api("/api/students?" + q);
    afficher();
  };

  let timer;
  document.getElementById("search").oninput = () => { clearTimeout(timer); page = 1; timer = setTimeout(charger, 250); };
  document.getElementById("filiere").onchange = () => { page = 1; charger(); };
  document.getElementById("niveau").onchange = () => { page = 1; charger(); };
  document.getElementById("tri").onchange = () => { charger(); };
  document.getElementById("add").onclick = () => formEtudiant(null, (e) => { location.hash = `#etudiant/${enc(e._id)}`; });
  document.getElementById("export").onclick = () => {
    telechargerCSV("etudiants.csv", [
      ["Matricule", "Nom", "Prénom", "Genre", "Filière", "Niveau", "Email", "Téléphone", "Ville", "Crédits validés", "Crédits total", "Moyenne", "Mention"],
      ...etudiants.map((e) => [e._id, e.nom, e.prenom, e.genre, e.filiere, e.niveau, e.contact?.email, e.contact?.telephone, e.contact?.ville,
        e.creditsValides, e.creditsTotal, e.moyenne != null ? String(e.moyenne).replace(".", ",") : "", e.moyenne != null ? mention(e.moyenne) : ""])
    ]);
  };
  await charger();
}

function supprimerEtudiant(e, apres) {
  confirmer(`Supprimer définitivement <b>${esc(e.prenom)} ${esc(e.nom)}</b> (${esc(e._id)}) ainsi que toutes ses notes ?`, async () => {
    try { await api(`/api/students/${enc(e._id)}`, { method: "DELETE" }); toast("Étudiant supprimé"); apres(); }
    catch (err) { toast(err.message, "err"); }
  });
}

async function formEtudiant(e, apres) {
  const modif = !!e;
  const groupes = await api("/api/groupes").catch(() => []);
  openModal(modif ? `Modifier – ${e.prenom} ${e.nom}` : "Nouvel étudiant", `
    <form class="form" id="f-etu">
      <label>Prénom <input name="prenom" required value="${esc(e?.prenom)}"></label>
      <label>Nom <input name="nom" required value="${esc(e?.nom)}"></label>
      <label>Genre
        <select name="genre"><option value="M" ${e?.genre === "M" ? "selected" : ""}>Masculin</option><option value="F" ${e?.genre === "F" ? "selected" : ""}>Féminin</option></select>
      </label>
      <label>Date de naissance <input name="dateNaissance" type="date" value="${isoDate(e?.dateNaissance)}"></label>
      <label class="full">Email <input name="email" type="email" required value="${esc(e?.contact?.email)}"></label>
      <label>Téléphone <input name="telephone" value="${esc(e?.contact?.telephone)}"></label>
      <label>Ville <input name="ville" value="${esc(e?.contact?.ville)}"></label>
      <label class="full">Filière <select name="filiere">${optionsFilieres(e?.filiere, null)}</select></label>
      <label>Niveau <select name="niveau">${optionsListe(META.niveaux, e?.niveau ?? 3)}</select></label>
      <label>Année d'inscription <input name="anneeInscription" type="number" min="2000" max="2100" value="${esc(e?.anneeInscription ?? new Date().getFullYear())}"></label>
      <label class="full">Groupe <select name="groupe" id="f-etu-groupe"></select></label>
      <div class="form-actions">
        <button type="button" class="btn btn-light" onclick="closeModal()">Annuler</button>
        <button type="submit" class="btn">${modif ? "Enregistrer" : "Créer l'étudiant"}</button>
      </div>
    </form>`);
  // La liste des groupes dépend de la filière et du niveau choisis
  const form = document.getElementById("f-etu");
  const majGroupes = () => {
    const fi = form.filiere.value, ni = Number(form.niveau.value);
    const options = groupes.filter((g) => g.filiere === fi && g.niveau === ni);
    const actuel = e && e.filiere === fi && Number(e.niveau) === ni ? e.groupe : "";
    document.getElementById("f-etu-groupe").innerHTML = `<option value="">Automatique (groupe le moins rempli)</option>` +
      options.map((g) => `<option value="${esc(g._id)}" ${g._id === actuel ? "selected" : ""}>${esc(g.nom)} – ${g.effectif} étudiant(s)</option>`).join("");
  };
  form.filiere.onchange = majGroupes;
  form.niveau.onchange = majGroupes;
  majGroupes();
  brancherFormulaire("f-etu",
    (data) => modif ? api(`/api/students/${enc(e._id)}`, { method: "PUT", body: data }) : api("/api/students", { method: "POST", body: data }),
    modif ? "Étudiant modifié" : "Étudiant créé", apres);
}

// =====================================================================
// ÉTUDIANT – fiche
// =====================================================================
async function pageEtudiant(id) {
  const [e, cours] = await Promise.all([api(`/api/students/${enc(id)}`), api("/api/courses")]);
  const coursDispo = cours.filter((c) => !e.inscriptions.some((i) => i.cours === c._id));
  const absences = e.inscriptions.reduce((s, i) => s + (i.absences || 0), 0);
  const semestres = [...new Set(e.inscriptions.map((i) => i.semestre || "—"))].sort();

  // Document tel qu'il est stocké (sans les champs calculés par l'API)
  const brut = { ...e, inscriptions: e.inscriptions.map(({ moyenne, valide, credits, ...i }) => i) };
  ["moyenne", "creditsValides", "creditsTotal", "nbCours", "rang", "effectifPromo"].forEach((k) => delete brut[k]);

  app.innerHTML = `
    <a href="#etudiants" class="back">← Retour à la liste des étudiants</a>
    <div class="card profile mb">
      <div class="avatar ${e.genre === "F" ? "f" : ""}">${esc(initiales(e.prenom, e.nom))}</div>
      <div>
        <h2>${esc(e.prenom)} ${esc(e.nom.toUpperCase())}</h2>
        <div class="meta">
          <span>Matricule <b class="code">${esc(e._id)}</b></span>
          <span>${esc(nomFiliere(e.filiere))} (${esc(e.filiere)}) – niveau ${esc(e.niveau)}</span>
          <span>Groupe ${e.groupe ? `<a href="#emploi/groupe:${enc(e.groupe)}"><b>${esc(e.groupe)}</b></a>` : "—"}</span>
        </div>
        <div class="meta">
          <span>✉ ${esc(e.contact?.email)}</span>
          ${e.contact?.telephone ? `<span>☏ ${esc(e.contact.telephone)}</span>` : ""}
          ${e.contact?.ville ? `<span>⌂ ${esc(e.contact.ville)}</span>` : ""}
          ${e.dateNaissance ? `<span>Né(e) le ${fmtDate(e.dateNaissance)} (${age(e.dateNaissance)} ans)</span>` : ""}
        </div>
      </div>
      <div class="big">
        <b style="color:${e.moyenne != null ? couleur(e.moyenne) : "inherit"}">${fmt(e.moyenne)}</b>
        <span class="muted">${e.moyenne != null ? mention(e.moyenne) : "Aucune note"}</span>
      </div>
      <div class="buttons">
        <a class="btn btn-or" href="#releve/${enc(e._id)}">📜 Relevé de notes</a>
        ${e.groupe ? `<a class="btn btn-light" href="#emploi/groupe:${enc(e.groupe)}">🗓 Emploi du temps</a>` : ""}
        <button class="btn" id="inscrire" ${coursDispo.length ? "" : "disabled"}>＋ Inscrire à un cours</button>
        <button class="btn btn-light" id="modifier">Modifier la fiche</button>
        <div style="flex:1"></div>
        <button class="btn btn-danger" id="supprimer">Supprimer l'étudiant</button>
      </div>
    </div>

    <div class="grid grid-kpi">
      ${kpi("Crédits validés", `${e.creditsValides}<small style="font-size:18px">/${e.creditsTotal}</small>`, "ECTS", "green")}
      ${kpi("Rang", e.rang ? `${e.rang}<small style="font-size:18px">/${e.effectifPromo}</small>` : "—", `${esc(e.filiere)} niveau ${esc(e.niveau)}`, "navy")}
      ${kpi("Cours suivis", e.nbCours, `${semestres.length} semestre(s)`, "")}
      ${kpi("Absences", absences, "séances au total", "bordeaux")}
      ${kpi("Décision", `<span style="font-size:22px">${decision(e)}</span>`, "jury de fin d'année", "")}
    </div>

    <div class="card mb">
      <div class="card-title"><h3>Inscriptions et résultats</h3><small>Moyenne du cours = contrôle × 40 % + examen × 60 %</small></div>
      ${e.inscriptions.length ? semestres.map((sem) => `
        <p class="semestre-title">Semestre ${esc(sem.replace("S", ""))}</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Code</th><th>Unité d'enseignement</th><th>Enseignant</th><th class="center">Crédits</th><th class="num">Contrôle</th><th class="num">Examen</th><th class="num">Moyenne</th><th class="center">Abs.</th><th>Résultat</th><th></th></tr></thead>
          <tbody>
          ${e.inscriptions.filter((i) => (i.semestre || "—") === sem).map((i) => `
            <tr>
              <td><a href="#cours/${enc(i.cours)}" class="code">${esc(i.cours)}</a></td>
              <td>${esc(i.intitule || "")}</td>
              <td>${esc(i.enseignant)}</td>
              <td class="center">${i.credits}</td>
              <td class="num">${fmt(i.notes.controle)}</td>
              <td class="num">${fmt(i.notes.examen)}</td>
              <td class="num">${badgeNote(i.moyenne)}</td>
              <td class="center">${i.absences ?? 0}</td>
              <td>${i.valide ? `<span class="badge b-green">Validé</span>` : `<span class="badge b-red">Non validé</span>`}</td>
              <td class="actions">
                <button class="btn btn-light btn-sm" data-notes="${esc(i.cours)}">Notes</button>
                <button class="btn btn-danger btn-sm" data-desinscrire="${esc(i.cours)}">Retirer</button>
              </td>
            </tr>`).join("")}
          </tbody>
        </table></div>`).join("") : `<p class="empty">Aucune inscription pour le moment.</p>`}
    </div>

    <div class="card">
      <details>
        <summary>🧩 Document MongoDB stocké dans la collection <code>students</code> (documents imbriqués)</summary>
        <pre class="json">${jsonHtml(brut)}</pre>
      </details>
    </div>`;

  const recharger = () => pageEtudiant(id);
  const base = `/api/students/${enc(id)}/inscriptions`;

  document.getElementById("modifier").onclick = () => formEtudiant(e, recharger);
  document.getElementById("supprimer").onclick = () => supprimerEtudiant(e, () => { location.hash = "#etudiants"; });

  document.getElementById("inscrire").onclick = () => {
    const recommandes = coursDispo.filter((c) => (c.filieres || []).includes(e.filiere));
    const autres = coursDispo.filter((c) => !(c.filieres || []).includes(e.filiere));
    const opt = (c) => `<option value="${esc(c._id)}">${esc(c._id)} – ${esc(c.intitule)} (${esc(c.semestre)}, ${c.credits} cr.)</option>`;
    openModal("Inscrire à un cours", `
      <form class="form" id="f-ins">
        <label class="full">Cours
          <select name="cours">
            ${recommandes.length ? `<optgroup label="Cours de la filière ${esc(e.filiere)}">${recommandes.map(opt).join("")}</optgroup>` : ""}
            ${autres.length ? `<optgroup label="Autres cours">${autres.map(opt).join("")}</optgroup>` : ""}
          </select>
        </label>
        <label>Note de contrôle /20 <input name="controle" type="number" min="0" max="20" step="0.25" required></label>
        <label>Note d'examen /20 <input name="examen" type="number" min="0" max="20" step="0.25" required></label>
        <label>Absences <input name="absences" type="number" min="0" value="0"></label>
        <div class="form-actions">
          <button type="button" class="btn btn-light" onclick="closeModal()">Annuler</button>
          <button type="submit" class="btn">Inscrire</button>
        </div>
      </form>`);
    brancherFormulaire("f-ins", (data) => api(base, { method: "POST", body: data }), "Inscription ajoutée", recharger);
  };

  app.querySelectorAll("[data-notes]").forEach((b) => b.onclick = () => {
    const i = e.inscriptions.find((x) => x.cours === b.dataset.notes);
    openModal(`Notes – ${i.cours} ${i.intitule ? "· " + i.intitule : ""}`, `
      <form class="form" id="f-notes">
        <label>Note de contrôle /20 <input name="controle" type="number" min="0" max="20" step="0.25" required value="${esc(i.notes.controle)}"></label>
        <label>Note d'examen /20 <input name="examen" type="number" min="0" max="20" step="0.25" required value="${esc(i.notes.examen)}"></label>
        <label>Absences <input name="absences" type="number" min="0" value="${esc(i.absences ?? 0)}"></label>
        <div class="form-actions">
          <button type="button" class="btn btn-light" onclick="closeModal()">Annuler</button>
          <button type="submit" class="btn">Enregistrer</button>
        </div>
      </form>`);
    brancherFormulaire("f-notes", (data) => api(`${base}/${enc(i.cours)}`, { method: "PUT", body: data }), "Notes enregistrées", recharger);
  });

  app.querySelectorAll("[data-desinscrire]").forEach((b) => b.onclick = () =>
    confirmer(`Retirer <b>${esc(b.dataset.desinscrire)}</b> des inscriptions ? Les notes de ce cours seront supprimées.`, async () => {
      try { await api(`${base}/${enc(b.dataset.desinscrire)}`, { method: "DELETE" }); toast("Inscription retirée"); recharger(); }
      catch (err) { toast(err.message, "err"); }
    }, "Retirer"));
}

// =====================================================================
// RELEVÉ DE NOTES (imprimable)
// =====================================================================
async function pageReleve(id) {
  const e = await api(`/api/students/${enc(id)}`);
  const semestres = [...new Set(e.inscriptions.map((i) => i.semestre || "—"))].sort();
  const crest = document.querySelector(".crest").outerHTML;

  app.innerHTML = `
    <div class="toolbar no-print">
      <a href="#etudiant/${enc(e._id)}" class="btn btn-light">← Retour à la fiche</a>
      <div class="spacer"></div>
      <button class="btn btn-or" onclick="window.print()">🖨 Imprimer / Enregistrer en PDF</button>
    </div>
    <article class="releve">
      <div class="releve-head">
        ${crest}
        <div class="inst"><strong>UniManager</strong><span>Établissement d'enseignement supérieur · Direction des études</span></div>
        <div class="ref">Réf. RN-${esc(e._id)}-${esc(META.annee.slice(0, 4))}<br>Édité le ${fmtDate(new Date())}</div>
      </div>
      <h2>RELEVÉ DE NOTES</h2>
      <p class="annee">Année universitaire ${esc(META.annee.replace("-", "–"))}</p>

      <dl class="info">
        <dt>Nom et prénom</dt><dd>${esc(e.nom.toUpperCase())} ${esc(e.prenom)}</dd>
        <dt>Matricule</dt><dd>${esc(e._id)}</dd>
        <dt>Date de naissance</dt><dd>${fmtDate(e.dateNaissance)}</dd>
        <dt>Niveau</dt><dd>${esc(e.niveau)}<sup>e</sup> année</dd>
        <dt>Filière</dt><dd>${esc(nomFiliere(e.filiere))}</dd>
        <dt>Email</dt><dd>${esc(e.contact?.email)}</dd>
      </dl>

      ${semestres.map((sem) => {
        const ins = e.inscriptions.filter((i) => (i.semestre || "—") === sem);
        const cr = ins.reduce((s, i) => s + i.credits, 0);
        const crv = ins.filter((i) => i.valide).reduce((s, i) => s + i.credits, 0);
        const moy = cr ? ins.reduce((s, i) => s + i.moyenne * i.credits, 0) / cr : null;
        return `
        <p class="semestre-title">Semestre ${esc(sem.replace("S", ""))}</p>
        <table>
          <thead><tr><th>Code</th><th>Unité d'enseignement</th><th class="center">Crédits</th><th class="num">Contrôle</th><th class="num">Examen</th><th class="num">Moyenne /20</th><th>Résultat</th></tr></thead>
          <tbody>
            ${ins.map((i) => `<tr><td class="code">${esc(i.cours)}</td><td>${esc(i.intitule || "")}</td><td class="center">${i.credits}</td>
              <td class="num">${fmt(i.notes.controle)}</td><td class="num">${fmt(i.notes.examen)}</td><td class="num"><b>${fmt(i.moyenne)}</b></td>
              <td>${i.valide ? "Validé" : "Non validé"}</td></tr>`).join("")}
            <tr class="total"><td colspan="2">Moyenne du semestre</td><td class="center">${crv}/${cr}</td><td></td><td></td><td class="num">${fmt(moy)}</td><td>${moy >= 10 ? "Validé" : "Non validé"}</td></tr>
          </tbody>
        </table>`;
      }).join("")}

      <div class="synthese">
        <div><span>Moyenne générale</span><b>${fmt(e.moyenne)} / 20</b></div>
        <div><span>Crédits validés</span><b>${e.creditsValides} / ${e.creditsTotal}</b></div>
        <div><span>Mention</span><b>${mention(e.moyenne)}</b></div>
        <div><span>Décision du jury</span><b>${decision(e)}</b></div>
      </div>

      <div class="signature">
        <div>Fait le ${fmtDate(new Date())}</div>
        <div class="sig">Le Directeur des études<div></div>Signature et cachet</div>
      </div>
      <p class="bareme">Barème : moyenne d'une unité = contrôle continu × 40 % + examen final × 60 %. Une unité est validée à partir de 10/20.
      La moyenne générale est pondérée par les crédits. Mentions : Passable (10–12), Assez bien (12–14), Bien (14–16), Très bien (≥ 16).</p>
    </article>`;
}

// =====================================================================
// COURS – liste
// =====================================================================
async function pageCours() {
  const f = JSON.parse(sessionStorage.getItem("filtres-cours") || "{}");
  app.innerHTML = `
    <div class="toolbar">
      <select id="filiere">${optionsFilieres(f.filiere)}</select>
      <select id="semestre">${optionsListe(META.semestres, f.semestre, "Tous les semestres")}</select>
      <span class="count" id="count"></span>
      <div class="spacer"></div>
      <button class="btn btn-or" id="add">＋ Nouveau cours</button>
    </div>
    <div class="grid grid-cards" id="liste"></div>`;

  const charger = async () => {
    const filtres = { filiere: document.getElementById("filiere").value, semestre: document.getElementById("semestre").value };
    sessionStorage.setItem("filtres-cours", JSON.stringify(filtres));
    const q = new URLSearchParams(Object.entries(filtres).filter(([, v]) => v));
    const cours = await api("/api/courses?" + q);
    document.getElementById("count").textContent = `${cours.length} cours`;
    document.getElementById("liste").innerHTML = cours.length ? cours.map((c) => `
      <a class="card item" href="#cours/${enc(c._id)}">
        <div><span class="code">${esc(c._id)}</span> <span class="badge b-or">${esc(c.semestre)}</span> <span class="badge b-navy">${c.credits} crédits</span></div>
        <h3>${esc(c.intitule)}</h3>
        <p class="sub">${(c.filieres || []).map(esc).join(" · ")} — niveau ${esc(c.niveau ?? "—")}</p>
        <div class="row"><span>Responsable</span><b>${esc(c.infoEnseignant ? `${c.infoEnseignant.prenom} ${c.infoEnseignant.nom}` : c.enseignant?.nom)}</b></div>
        <div class="row"><span>Étudiants inscrits</span><b>${c.nbInscrits}</b></div>
        <div class="row"><span>Moyenne du cours</span>${badgeNote(c.moyenne)}</div>
        <div class="foot">
          <div class="row" style="border:none;padding-bottom:4px"><span>Taux de réussite</span><b>${c.tauxReussite ?? "—"}${c.tauxReussite != null ? " %" : ""}</b></div>
          ${barre(c.tauxReussite || 0, 100)}
        </div>
      </a>`).join("") : `<div class="card empty">Aucun cours.</div>`;
  };

  document.getElementById("filiere").onchange = charger;
  document.getElementById("semestre").onchange = charger;
  document.getElementById("add").onclick = () => formCours(null, (c) => { location.hash = `#cours/${enc(c._id)}`; });
  await charger();
}

async function formCours(c, apres) {
  const modif = !!c;
  const profs = await api("/api/teachers");
  openModal(modif ? `Modifier le cours ${c._id}` : "Nouveau cours", `
    <form class="form" id="f-cours">
      <label>Code <input name="code" required maxlength="10" value="${esc(c?._id)}" ${modif ? "disabled" : ""} placeholder="ex : BIGDATA"></label>
      <label>Crédits (ECTS) <input name="credits" type="number" min="1" max="10" required value="${esc(c?.credits ?? 4)}"></label>
      <label class="full">Intitulé <input name="intitule" required value="${esc(c?.intitule)}"></label>
      <label>Semestre <select name="semestre">${optionsListe(META.semestres, c?.semestre ?? "S7")}</select></label>
      <label>Niveau <select name="niveau">${optionsListe(META.niveaux, c?.niveau ?? 4)}</select></label>
      <fieldset><legend>Filières concernées</legend><div class="checks">
        ${Object.keys(META.filieres).map((fi) => `<label><input type="checkbox" name="filieres" value="${fi}" ${(c?.filieres || []).includes(fi) ? "checked" : ""}> ${fi}</label>`).join("")}
      </div></fieldset>
      <label class="full">Enseignant responsable
        <select name="enseignantId" required>${profs.map((t) => `<option value="${esc(t._id)}" ${c?.enseignant?.id === t._id ? "selected" : ""}>${esc(t.nom)} ${esc(t.prenom)} – ${esc(t.departement || "")}</option>`).join("")}</select>
      </label>
      <label class="full">Chapitres <span class="hint">séparés par des virgules</span><input name="chapitres" value="${esc((c?.chapitres || []).join(", "))}"></label>
      <div class="third">
        <label>Heures de cours <input name="vhCours" type="number" min="0" value="${esc(c?.volumeHoraire?.cours ?? 24)}"></label>
        <label>Heures de TD <input name="vhTd" type="number" min="0" value="${esc(c?.volumeHoraire?.td ?? 16)}"></label>
        <label>Heures de TP <input name="vhTp" type="number" min="0" value="${esc(c?.volumeHoraire?.tp ?? 8)}"></label>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-light" onclick="closeModal()">Annuler</button>
        <button type="submit" class="btn">${modif ? "Enregistrer" : "Créer le cours"}</button>
      </div>
    </form>`);
  brancherFormulaire("f-cours", (data) => {
    if (!data.filieres) data.filieres = [];
    return modif ? api(`/api/courses/${enc(c._id)}`, { method: "PUT", body: data }) : api("/api/courses", { method: "POST", body: data });
  }, modif ? "Cours modifié" : "Cours créé", apres);
}

// =====================================================================
// COURS – fiche détaillée
// =====================================================================
async function pageCoursDetail(code) {
  const c = await api(`/api/courses/${enc(code)}`);
  const prof = c.infoEnseignant;
  const vh = c.volumeHoraire || {};
  const labelsDistrib = { 0: "0–6", 6: "6–8", 8: "8–10", 10: "10–12", 12: "12–14", 14: "14–16", 16: "16–20" };

  app.innerHTML = `
    <a href="#cours" class="back">← Retour au catalogue des cours</a>
    <div class="grid grid-2">
      <div class="card">
        <div><span class="code" style="font-size:16px">${esc(c._id)}</span> <span class="badge b-or">${esc(c.semestre)}</span> <span class="badge b-navy">${c.credits} crédits ECTS</span></div>
        <h2 style="font-size:26px;margin:8px 0 14px">${esc(c.intitule)}</h2>
        <dl class="info">
          <dt>Filières</dt><dd>${(c.filieres || []).map((f) => `<span class="tag">${esc(f)}</span>`).join("") || "—"}</dd>
          <dt>Niveau</dt><dd>${esc(c.niveau ?? "—")}</dd>
          <dt>Volume horaire</dt><dd>${vh.cours ?? 0} h cours · ${vh.td ?? 0} h TD · ${vh.tp ?? 0} h TP <span class="muted">(${(vh.cours || 0) + (vh.td || 0) + (vh.tp || 0)} h)</span></dd>
          <dt>Chapitres</dt><dd>${(c.chapitres || []).map((x) => `<span class="tag">${esc(x)}</span>`).join("") || "—"}</dd>
          <dt>Responsable</dt><dd>${prof ? `<a href="#enseignant/${enc(c.enseignant.id)}">${esc(prof.prenom)} ${esc(prof.nom)}</a> <span class="muted">– ${esc(prof.grade)}</span>` : esc(c.enseignant?.nom)}</dd>
        </dl>
        <div class="toolbar" style="margin:18px 0 0">
          <button class="btn btn-light" id="modifier">Modifier le cours</button>
          <button class="btn btn-danger" id="supprimer">Supprimer</button>
        </div>
      </div>
      <div class="card">
        <div class="card-title"><h3>Répartition des moyennes</h3><small>${c.nbInscrits} étudiant(s)</small></div>
        <div class="chart-box" style="height:250px"><canvas id="ch-distrib"></canvas></div>
      </div>
    </div>

    <div class="grid grid-kpi">
      ${kpi("Inscrits", c.nbInscrits, "étudiants", "navy")}
      ${kpi("Moyenne", fmt(c.moyenne), "sur 20", "bordeaux")}
      ${kpi("Note min / max", c.stats ? `${fmt(c.stats.min, 1)} <small style="font-size:18px">/ ${fmt(c.stats.max, 1)}</small>` : "—", "moyennes extrêmes", "")}
      ${kpi("Écart-type", c.stats ? fmt(c.stats.ecartType) : "—", "dispersion des notes", "")}
      ${kpi("Réussite", c.tauxReussite != null ? c.tauxReussite + " %" : "—", "moyenne ≥ 10", "green")}
    </div>

    <div class="card">
      <div class="card-title"><h3>Étudiants inscrits</h3><button class="btn btn-light btn-sm" id="export">⬇ Export CSV</button></div>
      ${c.etudiants.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Rang</th><th>Étudiant</th><th>Filière</th><th class="num">Contrôle</th><th class="num">Examen</th><th class="num">Moyenne</th><th class="center">Abs.</th><th>Résultat</th></tr></thead>
        <tbody>${c.etudiants.map((e, i) => `
          <tr><td class="rank">${i + 1}</td>
          <td><a href="#etudiant/${enc(e._id)}">${esc(e.nom.toUpperCase())} ${esc(e.prenom)}</a> <span class="muted code" style="font-size:12px">${esc(e._id)}</span></td>
          <td>${esc(e.filiere)} ${esc(e.niveau)}</td>
          <td class="num">${fmt(e.notes.controle)}</td><td class="num">${fmt(e.notes.examen)}</td>
          <td class="num">${badgeNote(e.moyenne)}</td><td class="center">${e.absences ?? 0}</td>
          <td>${e.moyenne >= 10 ? `<span class="badge b-green">Validé</span>` : `<span class="badge b-red">Non validé</span>`}</td></tr>`).join("")}
        </tbody></table></div>` : `<p class="empty">Aucun étudiant inscrit à ce cours.</p>`}
    </div>`;

  graphique("ch-distrib", {
    type: "bar",
    data: { labels: c.distribution.map((d) => labelsDistrib[d._id] || d._id),
      datasets: [{ data: c.distribution.map((d) => d.nb), borderRadius: 4,
        backgroundColor: c.distribution.map((d) => (d._id < 10 ? "#a4262c" : d._id < 14 ? "#b38b4d" : "#13294b")) }] },
    options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });

  document.getElementById("modifier").onclick = () => formCours(c, () => pageCoursDetail(code));
  document.getElementById("supprimer").onclick = () =>
    confirmer(`Supprimer le cours <b>${esc(c._id)} – ${esc(c.intitule)}</b> ?`, async () => {
      try { await api(`/api/courses/${enc(c._id)}`, { method: "DELETE" }); toast("Cours supprimé"); location.hash = "#cours"; }
      catch (err) { toast(err.message, "err"); }
    });
  document.getElementById("export").onclick = () => telechargerCSV(`cours-${c._id}.csv`, [
    ["Rang", "Matricule", "Nom", "Prénom", "Filière", "Niveau", "Contrôle", "Examen", "Moyenne", "Absences"],
    ...c.etudiants.map((e, i) => [i + 1, e._id, e.nom, e.prenom, e.filiere, e.niveau, e.notes.controle, e.notes.examen, String(e.moyenne).replace(".", ","), e.absences ?? 0])
  ]);
}

// =====================================================================
// ENSEIGNANTS
// =====================================================================
async function pageEnseignants() {
  const profs = await api("/api/teachers");
  app.innerHTML = `
    <div class="toolbar">
      <input type="search" id="search" placeholder="Rechercher un enseignant ou un département…">
      <span class="count">${profs.length} enseignants</span>
      <div class="spacer"></div>
      <button class="btn btn-or" id="add">＋ Nouvel enseignant</button>
    </div>
    <div class="grid grid-cards" id="liste"></div>`;

  const afficher = (q = "") => {
    const r = q.toLowerCase();
    const vue = profs.filter((t) => `${t.nom} ${t.prenom} ${t.departement} ${t.specialite}`.toLowerCase().includes(r));
    document.getElementById("liste").innerHTML = vue.map((t) => `
      <a class="card item" href="#enseignant/${enc(t._id)}">
        <div style="display:flex;gap:14px;align-items:center">
          <div class="avatar sm">${esc(initiales(t.prenom, t.nom))}</div>
          <div><h3 style="margin:0">${esc(t.prenom)} ${esc(t.nom)}</h3><p class="sub" style="margin:0">${esc(t.grade)}</p></div>
        </div>
        <div style="margin-top:14px">
          <div class="row"><span>Département</span><span>${esc(t.departement || "—")}</span></div>
          <div class="row"><span>Spécialité</span><span>${esc(t.specialite || "—")}</span></div>
          <div class="row"><span>Cours / Étudiants</span><b>${t.nbCours} / ${t.nbEtudiants}</b></div>
        </div>
        <div class="foot">${(t.coursEnseignes || []).map((c) => `<span class="tag code">${esc(c.code)}</span>`).join("")}</div>
      </a>`).join("") || `<div class="card empty">Aucun enseignant trouvé.</div>`;
  };
  document.getElementById("search").oninput = (e) => afficher(e.target.value);
  document.getElementById("add").onclick = () => formEnseignant(null, (t) => { location.hash = `#enseignant/${enc(t._id)}`; });
  afficher();
}

function formEnseignant(t, apres) {
  const modif = !!t;
  openModal(modif ? `Modifier – ${t.prenom} ${t.nom}` : "Nouvel enseignant", `
    <form class="form" id="f-prof">
      <label>Prénom <input name="prenom" required value="${esc(t?.prenom)}"></label>
      <label>Nom <input name="nom" required value="${esc(t?.nom)}"></label>
      <label class="full">Grade <select name="grade">${optionsListe(GRADES, t?.grade)}</select></label>
      <label>Département <input name="departement" required value="${esc(t?.departement)}"></label>
      <label>Spécialité <input name="specialite" value="${esc(t?.specialite)}"></label>
      <label class="full">Email <input name="email" type="email" required value="${esc(t?.contact?.email)}"></label>
      <label>Téléphone <input name="telephone" value="${esc(t?.contact?.telephone)}"></label>
      <label>Bureau <input name="bureau" value="${esc(t?.contact?.bureau)}"></label>
      <label>Date de recrutement <input name="dateRecrutement" type="date" value="${isoDate(t?.dateRecrutement)}"></label>
      <div class="form-actions">
        <button type="button" class="btn btn-light" onclick="closeModal()">Annuler</button>
        <button type="submit" class="btn">${modif ? "Enregistrer" : "Créer l'enseignant"}</button>
      </div>
    </form>`);
  brancherFormulaire("f-prof",
    (data) => modif ? api(`/api/teachers/${enc(t._id)}`, { method: "PUT", body: data }) : api("/api/teachers", { method: "POST", body: data }),
    modif ? "Enseignant modifié" : "Enseignant créé", apres);
}

async function pageEnseignant(id) {
  const t = await api(`/api/teachers/${enc(id)}`);
  const anciennete = t.dateRecrutement ? age(t.dateRecrutement) : null;
  const totalInscrits = t.cours.reduce((s, c) => s + c.nbInscrits, 0);
  const totalHeures = t.cours.reduce((s, c) => s + ((c.volumeHoraire?.cours || 0) + (c.volumeHoraire?.td || 0) + (c.volumeHoraire?.tp || 0)), 0);

  app.innerHTML = `
    <a href="#enseignants" class="back">← Retour au corps enseignant</a>
    <div class="card profile mb">
      <div class="avatar">${esc(initiales(t.prenom, t.nom))}</div>
      <div>
        <h2>${esc(t.prenom)} ${esc(t.nom)}</h2>
        <div class="meta"><span>${esc(t.grade)}</span><span>Département ${esc(t.departement || "—")}</span><span>${esc(t.specialite || "")}</span></div>
        <div class="meta">
          <span>✉ ${esc(t.contact?.email)}</span>
          ${t.contact?.telephone ? `<span>☏ ${esc(t.contact.telephone)}</span>` : ""}
          ${t.contact?.bureau ? `<span>Bureau ${esc(t.contact.bureau)}</span>` : ""}
        </div>
      </div>
      <div class="buttons">
        <button class="btn btn-light" id="modifier">Modifier</button>
        <div style="flex:1"></div>
        <button class="btn btn-danger" id="supprimer">Supprimer l'enseignant</button>
      </div>
    </div>

    <div class="grid grid-kpi">
      ${kpi("Cours", t.cours.length, "sous sa responsabilité", "navy")}
      ${kpi("Étudiants", totalInscrits, "inscriptions encadrées", "")}
      ${kpi("Charge horaire", totalHeures + " h", "cours + TD + TP", "bordeaux")}
      ${kpi("Ancienneté", anciennete != null ? anciennete + " ans" : "—", t.dateRecrutement ? "depuis " + new Date(t.dateRecrutement).getFullYear() : "", "")}
    </div>

    <div class="card">
      <div class="card-title"><h3>Cours enseignés</h3></div>
      ${t.cours.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Code</th><th>Intitulé</th><th>Semestre</th><th class="center">Crédits</th><th class="num">Inscrits</th><th class="num">Moyenne</th><th>Réussite</th></tr></thead>
        <tbody>${t.cours.map((c) => `
          <tr><td><a href="#cours/${enc(c._id)}" class="code">${esc(c._id)}</a></td><td>${esc(c.intitule)}</td><td>${esc(c.semestre)}</td>
          <td class="center">${c.credits}</td><td class="num">${c.nbInscrits}</td><td class="num">${badgeNote(c.moyenne)}</td>
          <td><span class="bar-inline">${barre(c.tauxReussite || 0, 100)}</span>${c.tauxReussite ?? "—"} %</td></tr>`).join("")}
        </tbody></table></div>` : `<p class="empty">Aucun cours attribué.</p>`}
    </div>`;

  document.getElementById("modifier").onclick = () => formEnseignant(t, () => pageEnseignant(id));
  document.getElementById("supprimer").onclick = () =>
    confirmer(`Supprimer <b>${esc(t.prenom)} ${esc(t.nom)}</b> ?`, async () => {
      try { await api(`/api/teachers/${enc(t._id)}`, { method: "DELETE" }); toast("Enseignant supprimé"); location.hash = "#enseignants"; }
      catch (err) { toast(err.message, "err"); }
    });
}


// =====================================================================
// CLASSEMENT (général, par filière, par niveau ou par promotion)
// =====================================================================
async function pageClassement() {
  const f = JSON.parse(sessionStorage.getItem("filtres-classement") || "{}");
  app.innerHTML = `
    <div class="toolbar">
      <label class="muted">Classer par</label>
      <select id="groupe">
        <option value="">Classement général</option>
        <option value="filiere" ${f.groupe === "filiere" ? "selected" : ""}>Par filière</option>
        <option value="niveau" ${f.groupe === "niveau" ? "selected" : ""}>Par niveau</option>
        <option value="promo" ${f.groupe === "promo" ? "selected" : ""}>Par promotion (filière + niveau)</option>
      </select>
      <select id="filiere">${optionsFilieres(f.filiere)}</select>
      <select id="niveau">${optionsListe(META.niveaux, f.niveau, "Tous les niveaux")}</select>
      <span class="count" id="count"></span>
    </div>
    <div id="zone"></div>`;

  const charger = async () => {
    const filtres = {
      groupe: document.getElementById("groupe").value,
      filiere: document.getElementById("filiere").value,
      niveau: document.getElementById("niveau").value
    };
    sessionStorage.setItem("filtres-classement", JSON.stringify(filtres));
    const s = await api("/api/stats" + (filtres.filiere ? `?filiere=${enc(filtres.filiere)}` : ""));
    const liste = s.classement.filter((e) => !filtres.niveau || String(e.niveau) === filtres.niveau);
    document.getElementById("count").textContent = `${liste.length} étudiant(s) classé(s)`;
    const zone = document.getElementById("zone");
    if (!liste.length) { zone.innerHTML = `<div class="card empty">Aucun étudiant classé pour ces critères.</div>`; return; }

    // Classement général : podium + tableau
    if (!filtres.groupe) {
      zone.innerHTML = podiumHtml(liste) + `<div class="card table-wrap">${tableClassement(liste)}</div>`;
      return;
    }

    // Classement par groupe : un tableau par filière, par niveau ou par promotion
    const cle = {
      filiere: (e) => e.filiere,
      niveau: (e) => String(e.niveau),
      promo: (e) => `${e.filiere}|${e.niveau}`
    }[filtres.groupe];
    const titre = {
      filiere: (k) => `${k} – ${nomFiliere(k)}`,
      niveau: (k) => `Niveau ${k}`,
      promo: (k) => { const [fi, ni] = k.split("|"); return `${fi} – niveau ${ni}`; }
    }[filtres.groupe];

    const groupes = {};
    liste.forEach((e) => (groupes[cle(e)] ??= []).push(e));   // la liste est déjà triée par moyenne
    zone.innerHTML = Object.keys(groupes).sort().map((k) => {
      const g = groupes[k];
      const moy = g.reduce((t, e) => t + e.moyenne, 0) / g.length;
      const reussite = Math.round((g.filter((e) => e.moyenne >= 10).length / g.length) * 100);
      const major = g[0];
      return `
        <div class="card mb table-wrap">
          <div class="card-title">
            <h3>${esc(titre(k))}</h3>
            <small>${g.length} étudiant(s) · moyenne ${fmt(moy)} · réussite ${reussite} % · major :
              <a href="#etudiant/${enc(major._id)}">${esc(major.prenom)} ${esc(major.nom)}</a> (${fmt(major.moyenne)})</small>
          </div>
          ${tableClassement(g)}
        </div>`;
    }).join("");
  };

  ["groupe", "filiere", "niveau"].forEach((id) => (document.getElementById(id).onchange = charger));
  await charger();
}

function podiumHtml(liste) {
  const podium = [liste[1], liste[0], liste[2]];
  return `<div class="podium">
    ${podium.map((e, i) => e ? `
      <div class="card place p${[2, 1, 3][i]}">
        <div class="rang">${[2, 1, 3][i]}<sup>${i === 1 ? "er" : "e"}</sup></div>
        <a href="#etudiant/${enc(e._id)}">${esc(e.prenom)} ${esc(e.nom)}</a>
        <div class="muted">${esc(e.filiere)} · niveau ${e.niveau}</div>
        <div class="moy">${fmt(e.moyenne)}</div>
        ${badgeMention(e.moyenne)}
      </div>` : "<div></div>").join("")}
  </div>`;
}

function tableClassement(liste) {
  const medailles = ["🥇", "🥈", "🥉"];
  return `<table>
    <thead><tr><th>Rang</th><th>Étudiant</th><th>Filière</th><th class="center">Niveau</th><th class="center">Crédits</th><th>Moyenne générale</th><th>Mention</th></tr></thead>
    <tbody>
    ${liste.map((e, i) => `
      <tr>
        <td class="rank">${medailles[i] || i + 1}</td>
        <td><a href="#etudiant/${enc(e._id)}">${esc(e.nom.toUpperCase())} ${esc(e.prenom)}</a></td>
        <td>${esc(e.filiere)}</td><td class="center">${e.niveau}</td>
        <td class="center">${e.creditsValides}/${e.creditsTotal}</td>
        <td><span class="bar-inline">${barre(e.moyenne)}</span><b>${fmt(e.moyenne)}</b></td>
        <td>${badgeMention(e.moyenne)}</td>
      </tr>`).join("")}
    </tbody>
  </table>`;
}

// =====================================================================
// EMPLOI DU TEMPS (par groupe, par salle ou par enseignant)
// =====================================================================
const TYPES_SEANCE = { CM: "Cours magistral", TD: "Travaux dirigés", TP: "Travaux pratiques" };

async function pageEmploi(param) {
  const [groupes, salles, profs] = await Promise.all([api("/api/groupes"), api("/api/salles"), api("/api/teachers")]);
  const memo = JSON.parse(sessionStorage.getItem("emploi") || "{}");
  let [vue, id] = param ? param.split(":") : [memo.vue || "groupe", memo.id];
  const listes = {
    groupe: groupes.map((g) => [g._id, `${g.nom} (${g.effectif} ét.)`]),
    salle: salles.map((s) => [s._id, `${s.nom} – ${s.type} (${s.capacite} pl.)`]),
    enseignant: profs.map((t) => [t._id, `${t.nom} ${t.prenom}`])
  };
  if (!listes[vue]) vue = "groupe";
  if (!listes[vue].some(([k]) => k === id)) id = listes[vue][0]?.[0];

  app.innerHTML = `
    <div class="toolbar no-print">
      <select id="vue">
        <option value="groupe" ${vue === "groupe" ? "selected" : ""}>Emploi du temps d'un groupe</option>
        <option value="salle" ${vue === "salle" ? "selected" : ""}>Occupation d'une salle</option>
        <option value="enseignant" ${vue === "enseignant" ? "selected" : ""}>Emploi du temps d'un enseignant</option>
      </select>
      <select id="cible" style="min-width:300px"></select>
      <div class="spacer"></div>
      <button class="btn btn-light" onclick="window.print()">🖨 Imprimer</button>
      <button class="btn btn-or" id="add">＋ Nouvelle séance</button>
    </div>
    <div id="zone"></div>`;

  const selVue = document.getElementById("vue");
  const selCible = document.getElementById("cible");
  const remplirCible = () => {
    selCible.innerHTML = listes[vue].map(([k, v]) => `<option value="${esc(k)}" ${k === id ? "selected" : ""}>${esc(v)}</option>`).join("");
    id = selCible.value;
  };

  const charger = async () => {
    sessionStorage.setItem("emploi", JSON.stringify({ vue, id }));
    const seances = id ? await api(`/api/seances?${vue}=${enc(id)}`) : [];
    const heures = seances.reduce((t, s) => t + (minutes(s.fin) - minutes(s.debut)) / 60, 0);
    const compte = (t) => seances.filter((s) => s.type === t).length;
    const titre = listes[vue].find(([k]) => k === id)?.[1] || "";

    document.getElementById("zone").innerHTML = `
      <div class="grid grid-kpi">
        ${kpi("Séances / semaine", seances.length, esc(titre), "navy")}
        ${kpi("Volume horaire", fmt(heures, 1) + " h", "par semaine", "bordeaux")}
        ${kpi("Cours magistraux", compte("CM"), "en amphithéâtre", "")}
        ${kpi("TD / TP", `${compte("TD")} / ${compte("TP")}`, "en salle et en laboratoire", "green")}
      </div>
      <div class="card table-wrap">
        <div class="card-title"><h3>Semaine type – ${esc(titre)}</h3>
          <small><span class="seance-leg cm">CM</span> <span class="seance-leg td">TD</span> <span class="seance-leg tp">TP</span> · clique sur une case vide pour ajouter une séance</small>
        </div>
        <table class="edt">
          <thead><tr><th class="edt-h"></th>${META.jours.map((j) => `<th>${j}</th>`).join("")}</tr></thead>
          <tbody>
          ${META.creneaux.map(([debut, fin], k) => `
            <tr>
              <td class="edt-h">${debut}<br><span class="muted">${fin}</span></td>
              ${META.jours.map((jour) => {
                const ici = seances.filter((s) => s.jour === jour && s.debut < fin && s.fin > debut);
                const ferme = jour === "Samedi" && k >= 2;
                return `<td class="edt-cell ${ferme ? "ferme" : ""}" data-jour="${jour}" data-creneau="${k}">
                  ${ici.map((s) => seanceHtml(s, vue)).join("")}
                </td>`;
              }).join("")}
            </tr>
            ${k === 1 ? `<tr class="pause"><td class="edt-h">12:15</td><td colspan="${META.jours.length}">Pause déjeuner</td></tr>` : ""}`).join("")}
          </tbody>
        </table>
      </div>`;

    document.querySelectorAll(".seance").forEach((el) => el.onclick = (ev) => {
      ev.stopPropagation();
      formSeance(seances.find((s) => s._id === el.dataset.id), null, charger);
    });
    document.querySelectorAll(".edt-cell:not(.ferme)").forEach((el) => el.onclick = () =>
      formSeance(null, { jour: el.dataset.jour, creneau: el.dataset.creneau, [vue]: id }, charger));
  };

  selVue.onchange = () => { vue = selVue.value; id = undefined; remplirCible(); charger(); };
  selCible.onchange = () => { id = selCible.value; charger(); };
  document.getElementById("add").onclick = () => formSeance(null, { [vue]: id }, charger);
  remplirCible();
  await charger();
}

const minutes = (h) => { const [a, b] = h.split(":").map(Number); return a * 60 + b; };

function seanceHtml(s, vue) {
  const groupes = s.groupes.length > 2 ? `${s.groupes.length} groupes` : s.groupes.map((g) => g.id).join(", ");
  return `<div class="seance ${s.type.toLowerCase()}" data-id="${esc(s._id)}" title="${esc(TYPES_SEANCE[s.type])} – ${esc(s.cours.intitule)}">
    <div class="seance-top"><b>${esc(s.cours.code)}</b><span>${s.type}</span></div>
    <div class="seance-titre">${esc(s.cours.intitule)}</div>
    ${vue !== "salle" ? `<div>⌂ ${esc(s.salle.nom)}</div>` : ""}
    ${vue !== "enseignant" ? `<div>👤 ${esc(s.enseignant.nom)}</div>` : ""}
    ${vue !== "groupe" ? `<div>◎ ${esc(groupes)}</div>` : ""}
  </div>`;
}

async function formSeance(s, preset, apres) {
  const modif = !!s;
  const [cours, groupes, salles, profs, toutes] = await Promise.all([
    api("/api/courses"), api("/api/groupes"), api("/api/salles"), api("/api/teachers"), api("/api/seances")]);
  preset = preset || {};

  // Cours proposé par défaut : celui de la séance, sinon un cours de la promo du groupe choisi
  const grpPreset = groupes.find((g) => g._id === preset.groupe);
  const coursDefaut = s?.cours.code
    || (grpPreset && cours.find((c) => c.niveau === grpPreset.niveau && (c.filieres || []).includes(grpPreset.filiere))?._id)
    || (preset.enseignant && cours.find((c) => c.enseignant?.id === preset.enseignant)?._id)
    || cours[0]?._id;
  const creneauActuel = s ? META.creneaux.findIndex(([d]) => d === s.debut) : Number(preset.creneau ?? 0);

  openModal(modif ? `Séance ${s._id}` : "Nouvelle séance", `
    <form class="form" id="f-seance">
      <label class="full">Cours
        <select name="cours" id="fs-cours">${cours.map((c) => `<option value="${esc(c._id)}" ${c._id === coursDefaut ? "selected" : ""}>${esc(c._id)} – ${esc(c.intitule)} (${(c.filieres || []).join("/")} ${c.niveau})</option>`).join("")}</select>
      </label>
      <label>Type
        <select name="type" id="fs-type">${Object.entries(TYPES_SEANCE).map(([k, v]) => `<option value="${k}" ${(s?.type || "CM") === k ? "selected" : ""}>${k} – ${v}</option>`).join("")}</select>
      </label>
      <label>Enseignant <select name="enseignantId" id="fs-prof">${profs.map((t) => `<option value="${esc(t._id)}">${esc(t.nom)} ${esc(t.prenom)}</option>`).join("")}</select></label>
      <fieldset><legend>Groupes concernés</legend><div class="checks" id="fs-groupes"></div></fieldset>
      <label>Jour <select name="jour" id="fs-jour">${META.jours.map((j) => `<option ${(s?.jour || preset.jour) === j ? "selected" : ""}>${j}</option>`).join("")}</select></label>
      <label>Créneau <select name="creneau" id="fs-creneau">${META.creneaux.map(([d, f], k) => `<option value="${k}" ${k === creneauActuel ? "selected" : ""}>${d} – ${f}</option>`).join("")}</select></label>
      <label class="full">Salle <span class="hint" id="fs-info"></span><select name="salle" id="fs-salle"></select></label>
      <div class="form-actions">
        ${modif ? `<button type="button" class="btn btn-danger" id="fs-suppr" style="margin-right:auto">Supprimer la séance</button>` : ""}
        <button type="button" class="btn btn-light" onclick="closeModal()">Annuler</button>
        <button type="submit" class="btn">${modif ? "Enregistrer" : "Planifier"}</button>
      </div>
    </form>`);

  const selCours = document.getElementById("fs-cours");
  const majCours = (initial) => {
    const c = cours.find((x) => x._id === selCours.value);
    if (!c) return;
    // Enseignant par défaut = responsable du cours
    document.getElementById("fs-prof").value = initial && s ? s.enseignant.id : c.enseignant?.id;
    // Groupes = ceux des promotions qui suivent ce cours
    const coches = initial && s ? s.groupes.map((g) => g.id) : initial && preset.groupe ? [preset.groupe] : [];
    const liste = groupes.filter((g) => g.niveau === c.niveau && (c.filieres || []).includes(g.filiere));
    document.getElementById("fs-groupes").innerHTML = liste.length ? liste.map((g) => `
      <label><input type="checkbox" name="groupes" value="${esc(g._id)}" ${coches.includes(g._id) ? "checked" : ""}> ${esc(g._id)} <span class="hint">(${g.effectif})</span></label>`).join("")
      + ` <button type="button" class="btn btn-light btn-sm" id="fs-tous">Tous</button>`
      : `<span class="hint">Aucun groupe pour cette promotion.</span>`;
    const tous = document.getElementById("fs-tous");
    if (tous) tous.onclick = () => {
      document.querySelectorAll("#fs-groupes input").forEach((i) => (i.checked = true));
      document.getElementById("fs-groupes").dispatchEvent(new Event("change"));
    };
  };
  // Liste des salles : indique celles qui sont occupées ou trop petites et propose une salle libre adaptée
  const selSalle = document.getElementById("fs-salle");
  const majSalles = (choisirAuto) => {
    const jour = document.getElementById("fs-jour").value;
    const [debut, fin] = META.creneaux[Number(document.getElementById("fs-creneau").value)];
    const coches = [...document.querySelectorAll("#fs-groupes input:checked")].map((i) => i.value);
    const effectif = groupes.filter((g) => coches.includes(g._id)).reduce((t, g) => t + g.effectif, 0);
    const typeVoulu = { CM: "Amphithéâtre", TD: "Salle de TD", TP: "Laboratoire" }[document.getElementById("fs-type").value];
    const occupee = (x) => toutes.find((z) => z._id !== s?._id && z.salle.id === x._id && z.jour === jour && z.debut < fin && z.fin > debut);
    const actuelle = selSalle.value || s?.salle.id || preset.salle;
    selSalle.innerHTML = META.typesSalle.map((t) => `<optgroup label="${t}">${salles.filter((x) => x.type === t).map((x) => {
      const o = occupee(x);
      const etat = o ? ` – occupée (${o.type} ${o.cours.code})` : x.capacite < effectif ? " – trop petite" : "";
      return `<option value="${esc(x._id)}">${esc(x.nom)} (${x.capacite} places)${etat}</option>`;
    }).join("")}</optgroup>`).join("");
    const libres = salles.filter((x) => !occupee(x) && x.capacite >= effectif);
    const ok = (id) => libres.some((x) => x._id === id);
    const choix = !choisirAuto && actuelle ? actuelle
      : ok(actuelle) && salles.find((x) => x._id === actuelle)?.type === typeVoulu ? actuelle
      : (libres.find((x) => x.type === typeVoulu) || libres[0] || salles[0])?._id;
    if (choix) selSalle.value = choix;
    document.getElementById("fs-info").textContent = `${effectif} étudiant(s) · ${libres.filter((x) => x.type === typeVoulu).length} ${typeVoulu.toLowerCase()}(s) libre(s) à ce créneau`;
  };

  selCours.onchange = () => { majCours(false); majSalles(true); };
  majCours(true);
  majSalles(!modif && !preset.salle);
  ["fs-type", "fs-jour", "fs-creneau"].forEach((id) => (document.getElementById(id).onchange = () => majSalles(true)));
  document.getElementById("fs-groupes").addEventListener("change", () => majSalles(true));

  if (modif) document.getElementById("fs-suppr").onclick = () =>
    confirmer(`Supprimer la séance <b>${esc(s.type)} ${esc(s.cours.code)}</b> du ${esc(s.jour)} ${esc(s.debut)} ?`, async () => {
      try { await api(`/api/seances/${enc(s._id)}`, { method: "DELETE" }); toast("Séance supprimée"); apres(); }
      catch (err) { toast(err.message, "err"); }
    });

  brancherFormulaire("f-seance", (data) => {
    if (!data.groupes) throw new Error("Coche au moins un groupe");
    return modif ? api(`/api/seances/${enc(s._id)}`, { method: "PUT", body: data }) : api("/api/seances", { method: "POST", body: data });
  }, modif ? "Séance modifiée" : "Séance planifiée", apres);
}

// =====================================================================
// GROUPES
// =====================================================================
async function pageGroupes() {
  const f = JSON.parse(sessionStorage.getItem("filtres-groupes") || "{}");
  app.innerHTML = `
    <div class="toolbar">
      <select id="filiere">${optionsFilieres(f.filiere)}</select>
      <select id="niveau">${optionsListe(META.niveaux, f.niveau, "Tous les niveaux")}</select>
      <span class="count" id="count"></span>
    </div>
    <div id="zone"></div>`;

  const charger = async () => {
    const filtres = { filiere: document.getElementById("filiere").value, niveau: document.getElementById("niveau").value };
    sessionStorage.setItem("filtres-groupes", JSON.stringify(filtres));
    const q = new URLSearchParams(Object.entries(filtres).filter(([, v]) => v));
    const groupes = await api("/api/groupes?" + q);
    document.getElementById("count").textContent = `${groupes.length} groupe(s)`;
    const promos = {};
    groupes.forEach((g) => (promos[`${g.filiere}|${g.niveau}`] ??= []).push(g));

    document.getElementById("zone").innerHTML = Object.entries(promos).map(([cle, liste]) => {
      const [fi, ni] = cle.split("|");
      const total = liste.reduce((t, g) => t + g.effectif, 0);
      return `
      <div class="card mb">
        <div class="card-title">
          <h3>${esc(fi)} – niveau ${esc(ni)} <small class="muted" style="font-family:var(--sans)">· ${esc(nomFiliere(fi))}</small></h3>
          <span><small>${total} étudiant(s)</small> <button class="btn btn-light btn-sm" data-ajout="${esc(cle)}">＋ Ajouter un groupe</button></span>
        </div>
        <div class="grid grid-cards">
          ${liste.map((g) => `
            <div class="groupe-card">
              <div class="groupe-num">G${g.numero}</div>
              <div style="flex:1">
                <b>${esc(g.nom)}</b>
                <div class="muted">${g.effectif} étudiant(s) · ${g.nbSeances} séance(s)/semaine</div>
                <div class="groupe-actions">
                  <a class="btn btn-light btn-sm" href="#emploi/groupe:${enc(g._id)}">🗓 Emploi du temps</a>
                  <button class="btn btn-light btn-sm" data-voir="${esc(g._id)}">Étudiants</button>
                  <button class="btn btn-danger btn-sm" data-suppr="${esc(g._id)}">Supprimer</button>
                </div>
              </div>
            </div>`).join("")}
        </div>
      </div>`;
    }).join("") || `<div class="card empty">Aucun groupe.</div>`;

    document.querySelectorAll("[data-ajout]").forEach((b) => b.onclick = async () => {
      const [filiere, niveau] = b.dataset.ajout.split("|");
      try { const g = await api("/api/groupes", { method: "POST", body: { filiere, niveau } }); toast(`${g.nom} créé`); charger(); }
      catch (err) { toast(err.message, "err"); }
    });
    document.querySelectorAll("[data-suppr]").forEach((b) => b.onclick = () =>
      confirmer(`Supprimer le groupe <b>${esc(b.dataset.suppr)}</b> ?`, async () => {
        try { await api(`/api/groupes/${enc(b.dataset.suppr)}`, { method: "DELETE" }); toast("Groupe supprimé"); charger(); }
        catch (err) { toast(err.message, "err"); }
      }));
    document.querySelectorAll("[data-voir]").forEach((b) => b.onclick = () =>
      voirGroupe(b.dataset.voir, groupes.filter((g) => g._id.split("-")[0] === b.dataset.voir.split("-")[0]), charger));
  };

  document.getElementById("filiere").onchange = charger;
  document.getElementById("niveau").onchange = charger;
  await charger();
}

// Liste des étudiants d'un groupe, avec possibilité de les changer de groupe
async function voirGroupe(id, groupesPromo, apres) {
  const g = await api(`/api/groupes/${enc(id)}`);
  openModal(`${g.nom} – ${g.effectif} étudiant(s)`, g.etudiants.length ? `
    <div class="table-wrap"><table>
      <thead><tr><th>Étudiant</th><th class="num">Moyenne</th><th>Changer de groupe</th></tr></thead>
      <tbody>${g.etudiants.map((e) => `
        <tr><td><a href="#etudiant/${enc(e._id)}">${esc(e.nom.toUpperCase())} ${esc(e.prenom)}</a></td>
        <td class="num">${badgeNote(e.moyenne)}</td>
        <td><select data-etu="${esc(e._id)}">${groupesPromo.map((x) => `<option value="${esc(x._id)}" ${x._id === id ? "selected" : ""}>${esc(x._id)}</option>`).join("")}</select></td></tr>`).join("")}
      </tbody>
    </table></div>` : `<p class="empty">Aucun étudiant dans ce groupe.</p>`);
  document.querySelectorAll("[data-etu]").forEach((sel) => sel.onchange = async () => {
    try {
      await api(`/api/students/${enc(sel.dataset.etu)}`, { method: "PUT", body: { groupe: sel.value } });
      toast(`Étudiant déplacé dans ${sel.value}`);
      sel.closest("tr").remove();
      apres();
    } catch (err) { toast(err.message, "err"); }
  });
}

// =====================================================================
// SALLES
// =====================================================================
async function pageSalles() {
  const f = sessionStorage.getItem("filtre-salles") || "";
  app.innerHTML = `
    <div class="toolbar">
      <select id="type">${optionsListe(META.typesSalle, f, "Tous les types de salle")}</select>
      <span class="count" id="count"></span>
      <div class="spacer"></div>
      <button class="btn btn-or" id="add">＋ Nouvelle salle</button>
    </div>
    <div class="card table-wrap" id="liste"></div>`;

  const charger = async () => {
    const type = document.getElementById("type").value;
    sessionStorage.setItem("filtre-salles", type);
    const salles = await api("/api/salles" + (type ? `?type=${enc(type)}` : ""));
    const places = salles.reduce((t, s) => t + s.capacite, 0);
    document.getElementById("count").textContent = `${salles.length} salle(s) · ${places} places`;
    document.getElementById("liste").innerHTML = `
      <table>
        <thead><tr><th>Code</th><th>Salle</th><th>Type</th><th>Bâtiment</th><th class="num">Capacité</th><th>Équipements</th><th class="num">Séances</th><th>Occupation</th><th></th></tr></thead>
        <tbody>${salles.map((s) => `
          <tr>
            <td class="code">${esc(s._id)}</td>
            <td><a href="#emploi/salle:${enc(s._id)}">${esc(s.nom)}</a></td>
            <td><span class="badge ${s.type === "Amphithéâtre" ? "b-navy" : s.type === "Laboratoire" ? "b-or" : "b-green"}">${esc(s.type)}</span></td>
            <td>${esc(s.batiment || "—")}</td>
            <td class="num">${s.capacite}</td>
            <td>${(s.equipements || []).map((x) => `<span class="tag">${esc(x)}</span>`).join("")}</td>
            <td class="num">${s.nbSeances}</td>
            <td><span class="bar-inline">${barreOccupation(s.tauxOccupation)}</span>${s.tauxOccupation} %</td>
            <td class="actions">
              <a class="btn btn-light btn-sm" href="#emploi/salle:${enc(s._id)}">Planning</a>
              <button class="btn btn-light btn-sm" data-edit="${esc(s._id)}">Modifier</button>
              <button class="btn btn-danger btn-sm" data-del="${esc(s._id)}">Supprimer</button>
            </td>
          </tr>`).join("")}
        </tbody>
      </table>`;
    document.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => formSalle(salles.find((s) => s._id === b.dataset.edit), charger));
    document.querySelectorAll("[data-del]").forEach((b) => b.onclick = () =>
      confirmer(`Supprimer la salle <b>${esc(b.dataset.del)}</b> ?`, async () => {
        try { await api(`/api/salles/${enc(b.dataset.del)}`, { method: "DELETE" }); toast("Salle supprimée"); charger(); }
        catch (err) { toast(err.message, "err"); }
      }));
  };
  document.getElementById("type").onchange = charger;
  document.getElementById("add").onclick = () => formSalle(null, charger);
  await charger();
}

function barreOccupation(pct) {
  const c = pct >= 75 ? "#a4262c" : pct >= 45 ? "#b38b4d" : "#1f7a4d";
  return `<div class="bar"><div style="width:${Math.min(100, pct)}%;background:${c}"></div></div>`;
}

function formSalle(s, apres) {
  const modif = !!s;
  openModal(modif ? `Modifier – ${s.nom}` : "Nouvelle salle", `
    <form class="form" id="f-salle">
      <label>Code <input name="code" required maxlength="12" value="${esc(s?._id)}" ${modif ? "disabled" : ""} placeholder="ex : B203"></label>
      <label>Type <select name="type">${optionsListe(META.typesSalle, s?.type || "Salle de TD")}</select></label>
      <label class="full">Nom <input name="nom" required value="${esc(s?.nom)}" placeholder="ex : Salle B203"></label>
      <label>Bâtiment <input name="batiment" value="${esc(s?.batiment)}"></label>
      <label>Capacité <input name="capacite" type="number" min="1" required value="${esc(s?.capacite ?? 40)}"></label>
      <label class="full">Équipements <span class="hint">séparés par des virgules</span><input name="equipements" value="${esc((s?.equipements || []).join(", "))}"></label>
      <div class="form-actions">
        <button type="button" class="btn btn-light" onclick="closeModal()">Annuler</button>
        <button type="submit" class="btn">${modif ? "Enregistrer" : "Créer la salle"}</button>
      </div>
    </form>`);
  brancherFormulaire("f-salle",
    (data) => modif ? api(`/api/salles/${enc(s._id)}`, { method: "PUT", body: data }) : api("/api/salles", { method: "POST", body: data }),
    modif ? "Salle modifiée" : "Salle créée", apres);
}
