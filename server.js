// =====================================================================
// server.js – API REST (Node.js + Express) pour la base MongoDB university_db
// Lancer :  node server.js   puis ouvrir http://localhost:3000
// =====================================================================
const express = require("express");
const { MongoClient } = require("mongodb");

const app = express();
app.use(express.json());
app.use(express.static("public"));

const client = new MongoClient("mongodb://127.0.0.1:27017");
let db;
const col = (nom) => db.collection(nom);

const FILIERES = {
  IIR: "Ingénierie Informatique et Réseaux",
  GC: "Génie Civil",
  GI: "Génie Industriel",
  GF: "Génie Financier"
};
const SEMESTRES = ["S5", "S6", "S7", "S8", "S9", "S10"];
const ANNEE = "2026-2027";
const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const CRENEAUX = [["08:30", "10:15"], ["10:30", "12:15"], ["14:00", "15:45"], ["16:00", "17:45"]];
const TYPES_SALLE = ["Amphithéâtre", "Salle de TD", "Laboratoire"];

// =====================================================================
// Briques d'agrégation réutilisables
// =====================================================================

// Moyenne d'un cours = contrôle × 0,4 + examen × 0,6
const moyenneCours = (i) => ({
  $add: [
    { $multiply: [`${i}.notes.controle`, 0.4] },
    { $multiply: [`${i}.notes.examen`, 0.6] }
  ]
});

// Enrichit un étudiant : moyenne par cours, crédits ($lookup sur courses),
// moyenne générale pondérée par les crédits, crédits validés
const enrichirEtudiant = [
  { $lookup: {
      from: "courses", localField: "inscriptions.cours", foreignField: "_id", as: "_coursInfo",
      pipeline: [{ $project: { credits: 1, intitule: 1 } }]
  } },
  { $addFields: {
      inscriptions: { $map: {
        input: "$inscriptions", as: "i",
        in: { $let: {
          vars: {
            c: { $first: { $filter: { input: "$_coursInfo", as: "c", cond: { $eq: ["$$c._id", "$$i.cours"] } } } },
            m: { $round: [moyenneCours("$$i"), 2] }
          },
          in: { $mergeObjects: ["$$i", {
            moyenne: "$$m",
            valide: { $gte: ["$$m", 10] },
            credits: { $ifNull: ["$$c.credits", 0] },
            intitule: { $ifNull: ["$$i.intitule", "$$c.intitule"] }
          }] }
        } }
      } }
  } },
  { $addFields: {
      nbCours: { $size: "$inscriptions" },
      creditsTotal: { $sum: "$inscriptions.credits" },
      creditsValides: { $sum: { $map: {
        input: { $filter: { input: "$inscriptions", as: "i", cond: "$$i.valide" } },
        as: "i", in: "$$i.credits"
      } } },
      _sommePonderee: { $sum: { $map: { input: "$inscriptions", as: "i", in: { $multiply: ["$$i.moyenne", "$$i.credits"] } } } }
  } },
  { $addFields: {
      moyenne: { $cond: [
        { $gt: ["$creditsTotal", 0] },
        { $round: [{ $divide: ["$_sommePonderee", "$creditsTotal"] }, 2] },
        null
      ] }
  } },
  { $project: { _coursInfo: 0, _sommePonderee: 0 } }
];

// Statistiques d'un cours calculées depuis la collection students
const statsDuCours = [
  { $lookup: {
      from: "students", let: { code: "$_id" }, as: "_st",
      pipeline: [
        { $match: { $expr: { $in: ["$$code", "$inscriptions.cours"] } } },
        { $unwind: "$inscriptions" },
        { $match: { $expr: { $eq: ["$inscriptions.cours", "$$code"] } } },
        { $project: { m: moyenneCours("$inscriptions") } },
        { $group: { _id: null, n: { $sum: 1 }, moy: { $avg: "$m" },
                    admis: { $sum: { $cond: [{ $gte: ["$m", 10] }, 1, 0] } } } }
      ]
  } },
  { $lookup: { from: "teachers", localField: "enseignant.id", foreignField: "_id", as: "infoEnseignant",
               pipeline: [{ $project: { nom: 1, prenom: 1, grade: 1, contact: 1 } }] } },
  { $addFields: {
      infoEnseignant: { $first: "$infoEnseignant" },
      nbInscrits: { $ifNull: [{ $first: "$_st.n" }, 0] },
      moyenne: { $round: [{ $first: "$_st.moy" }, 2] },
      tauxReussite: { $cond: [
        { $gt: [{ $ifNull: [{ $first: "$_st.n" }, 0] }, 0] },
        { $round: [{ $multiply: [{ $divide: [{ $first: "$_st.admis" }, { $first: "$_st.n" }] }, 100] }, 0] },
        null
      ] }
  } },
  { $project: { _st: 0 } }
];

// Transforme "a, b, c" en ["a","b","c"]
const liste = (v) => (Array.isArray(v) ? v : String(v || "").split(",")).map((s) => String(s).trim()).filter(Boolean);
const nombre = (v) => (v === "" || v === undefined || v === null ? undefined : Number(v));
const sansVides = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

// Prochain identifiant : E001, E002… / T01, T02…
async function prochainId(collection, prefixe, longueur) {
  const [dernier] = await col(collection).find({ _id: { $regex: `^${prefixe}\\d+$` } })
    .sort({ _id: -1 }).limit(1).toArray();
  const n = dernier ? parseInt(dernier._id.slice(prefixe.length), 10) + 1 : 1;
  return prefixe + String(n).padStart(longueur, "0");
}

// Gestion des erreurs commune à toutes les routes
const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    if (err.status) return res.status(err.status).json({ erreur: err.message });
    if (err.code === 11000) return res.status(400).json({ erreur: "Cet email ou cet identifiant existe déjà." });
    if (err.code === 121) return res.status(400).json({ erreur: "Données refusées par la validation du schéma (vérifie les champs obligatoires et que les notes sont entre 0 et 20)." });
    console.error(err);
    res.status(500).json({ erreur: err.message });
  });

// =====================================================================
// MÉTA
// =====================================================================
app.get("/api/meta", (req, res) => res.json({ filieres: FILIERES, niveaux: [1, 2, 3, 4, 5], semestres: SEMESTRES, annee: ANNEE, jours: JOURS, creneaux: CRENEAUX, typesSalle: TYPES_SALLE }));

// =====================================================================
// ÉTUDIANTS
// =====================================================================
app.get("/api/students", wrap(async (req, res) => {
  const filtre = {};
  if (req.query.filiere) filtre.filiere = req.query.filiere;
  if (req.query.niveau) filtre.niveau = Number(req.query.niveau);
  if (req.query.groupe) filtre.groupe = req.query.groupe;
  if (req.query.search) {
    const r = new RegExp(req.query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filtre.$or = [{ nom: r }, { prenom: r }, { _id: r }, { "contact.ville": r }, { "contact.email": r }];
  }
  const etudiants = await col("students")
    .aggregate([{ $match: filtre }, ...enrichirEtudiant, { $sort: { nom: 1, prenom: 1 } }])
    .toArray();
  res.json(etudiants);
}));

app.get("/api/students/:id", wrap(async (req, res) => {
  const [etudiant] = await col("students")
    .aggregate([{ $match: { _id: req.params.id } }, ...enrichirEtudiant])
    .toArray();
  if (!etudiant) return res.status(404).json({ erreur: "Étudiant introuvable" });

  // Rang dans sa filière et son niveau
  const promo = await col("students").aggregate([
    { $match: { filiere: etudiant.filiere, niveau: etudiant.niveau } },
    ...enrichirEtudiant,
    { $match: { moyenne: { $ne: null } } },
    { $sort: { moyenne: -1 } },
    { $project: { _id: 1 } }
  ]).toArray();
  const rang = promo.findIndex((s) => s._id === etudiant._id);
  etudiant.rang = rang >= 0 ? rang + 1 : null;
  etudiant.effectifPromo = promo.length;
  res.json(etudiant);
}));

const champsEtudiant = (b) => sansVides({
  nom: b.nom?.trim(), prenom: b.prenom?.trim(), genre: b.genre || undefined,
  filiere: b.filiere, niveau: nombre(b.niveau),
  dateNaissance: b.dateNaissance ? new Date(b.dateNaissance) : undefined,
  anneeInscription: nombre(b.anneeInscription),
  groupe: b.groupe || undefined
});

// Affecte automatiquement l'étudiant au groupe le moins rempli de sa promotion
async function groupeLeMoinsRempli(filiere, niveau) {
  const [g] = await col("groupes").aggregate([
    { $match: { filiere, niveau: Number(niveau) } },
    { $lookup: { from: "students", localField: "_id", foreignField: "groupe", as: "_m", pipeline: [{ $project: { _id: 1 } }] } },
    { $addFields: { effectif: { $size: "$_m" } } },
    { $sort: { effectif: 1, numero: 1 } },
    { $limit: 1 }
  ]).toArray();
  return g ? g._id : null;
}

app.post("/api/students", wrap(async (req, res) => {
  const b = req.body;
  const etudiant = {
    _id: await prochainId("students", "E", 3),
    ...champsEtudiant(b),
    contact: sansVides({ email: b.email?.trim().toLowerCase(), telephone: b.telephone || undefined, ville: b.ville || undefined }),
    inscriptions: []
  };
  if (!etudiant.groupe) etudiant.groupe = await groupeLeMoinsRempli(etudiant.filiere, etudiant.niveau);
  await col("students").insertOne(etudiant);
  res.status(201).json(etudiant);
}));

app.put("/api/students/:id", wrap(async (req, res) => {
  const b = req.body;
  const set = { ...champsEtudiant(b) };
  if (b.email !== undefined) set["contact.email"] = b.email.trim().toLowerCase();
  if (b.telephone !== undefined) set["contact.telephone"] = b.telephone;
  if (b.ville !== undefined) set["contact.ville"] = b.ville;
  if (b.groupe === "" && set.filiere && set.niveau) set.groupe = await groupeLeMoinsRempli(set.filiere, set.niveau);
  const r = await col("students").updateOne({ _id: req.params.id }, { $set: set });
  if (!r.matchedCount) return res.status(404).json({ erreur: "Étudiant introuvable" });
  res.json({ message: "Étudiant modifié" });
}));

app.delete("/api/students/:id", wrap(async (req, res) => {
  const r = await col("students").deleteOne({ _id: req.params.id });
  if (!r.deletedCount) return res.status(404).json({ erreur: "Étudiant introuvable" });
  res.json({ message: "Étudiant supprimé" });
}));

// ---------- Inscriptions et notes (tableau imbriqué) ----------
app.post("/api/students/:id/inscriptions", wrap(async (req, res) => {
  const { cours, controle, examen, absences } = req.body;
  const c = await col("courses").findOne({ _id: cours });
  if (!c) return res.status(404).json({ erreur: "Cours introuvable" });
  const r = await col("students").updateOne(
    { _id: req.params.id, "inscriptions.cours": { $ne: cours } },
    { $push: { inscriptions: {
        cours, intitule: c.intitule, semestre: c.semestre, anneeUniversitaire: ANNEE,
        enseignant: c.enseignant.nom,
        notes: { controle: Number(controle), examen: Number(examen) },
        absences: Number(absences) || 0
    } } }
  );
  if (!r.matchedCount) return res.status(400).json({ erreur: "Étudiant introuvable ou déjà inscrit à ce cours" });
  res.status(201).json({ message: "Inscription ajoutée" });
}));

app.put("/api/students/:id/inscriptions/:cours", wrap(async (req, res) => {
  const { controle, examen, absences } = req.body;
  const set = { "inscriptions.$.notes": { controle: Number(controle), examen: Number(examen) } };
  if (absences !== undefined && absences !== "") set["inscriptions.$.absences"] = Number(absences);
  const r = await col("students").updateOne(
    { _id: req.params.id, "inscriptions.cours": req.params.cours },
    { $set: set }                                   // opérateur positionnel $
  );
  if (!r.matchedCount) return res.status(404).json({ erreur: "Inscription introuvable" });
  res.json({ message: "Notes modifiées" });
}));

app.delete("/api/students/:id/inscriptions/:cours", wrap(async (req, res) => {
  const r = await col("students").updateOne(
    { _id: req.params.id },
    { $pull: { inscriptions: { cours: req.params.cours } } }
  );
  if (!r.modifiedCount) return res.status(404).json({ erreur: "Inscription introuvable" });
  res.json({ message: "Inscription supprimée" });
}));

// =====================================================================
// COURS
// =====================================================================
app.get("/api/courses", wrap(async (req, res) => {
  const filtre = {};
  if (req.query.filiere) filtre.filieres = req.query.filiere;
  if (req.query.semestre) filtre.semestre = req.query.semestre;
  if (req.query.niveau) filtre.niveau = Number(req.query.niveau);
  const cours = await col("courses").aggregate([{ $match: filtre }, ...statsDuCours, { $sort: { semestre: 1, _id: 1 } }]).toArray();
  res.json(cours);
}));

app.get("/api/courses/:id", wrap(async (req, res) => {
  const [cours] = await col("courses").aggregate([{ $match: { _id: req.params.id } }, ...statsDuCours]).toArray();
  if (!cours) return res.status(404).json({ erreur: "Cours introuvable" });

  // $facet : plusieurs résultats en une seule requête
  const [r] = await col("students").aggregate([
    { $match: { "inscriptions.cours": req.params.id } },
    { $unwind: "$inscriptions" },
    { $match: { "inscriptions.cours": req.params.id } },
    { $project: { nom: 1, prenom: 1, filiere: 1, niveau: 1,
                  notes: "$inscriptions.notes", absences: "$inscriptions.absences",
                  moyenne: { $round: [moyenneCours("$inscriptions"), 2] } } },
    { $facet: {
        etudiants: [{ $sort: { moyenne: -1 } }],
        stats: [{ $group: { _id: null, min: { $min: "$moyenne" }, max: { $max: "$moyenne" },
                            ecartType: { $stdDevPop: "$moyenne" } } }],
        distribution: [{ $bucket: { groupBy: "$moyenne", boundaries: [0, 6, 8, 10, 12, 14, 16, 20.01], default: "autre",
                                    output: { nb: { $sum: 1 } } } }]
    } }
  ]).toArray();

  cours.etudiants = r.etudiants;
  cours.stats = r.stats[0] || null;
  cours.distribution = r.distribution;
  res.json(cours);
}));

async function champsCours(b) {
  const t = b.enseignantId ? await col("teachers").findOne({ _id: b.enseignantId }) : null;
  if (b.enseignantId && !t) throw Object.assign(new Error("Enseignant introuvable"), { status: 400 });
  return sansVides({
    intitule: b.intitule?.trim(), credits: nombre(b.credits), semestre: b.semestre, niveau: nombre(b.niveau),
    filieres: b.filieres !== undefined ? liste(b.filieres) : undefined,
    chapitres: b.chapitres !== undefined ? liste(b.chapitres) : undefined,
    volumeHoraire: b.vhCours !== undefined
      ? { cours: nombre(b.vhCours) || 0, td: nombre(b.vhTd) || 0, tp: nombre(b.vhTp) || 0 } : undefined,
    enseignant: t ? { id: t._id, nom: `${t.nom} ${t.prenom}` } : undefined
  });
}

app.post("/api/courses", wrap(async (req, res) => {
  const code = String(req.body.code || "").trim().toUpperCase();
  if (!code) return res.status(400).json({ erreur: "Le code du cours est obligatoire" });
  let champs;
  try { champs = await champsCours(req.body); } catch (e) { return res.status(400).json({ erreur: e.message }); }
  const cours = { _id: code, ...champs };
  await col("courses").insertOne(cours);
  if (cours.enseignant) {
    await col("teachers").updateOne({ _id: cours.enseignant.id },
      { $push: { coursEnseignes: { code, intitule: cours.intitule } } });
  }
  res.status(201).json(cours);
}));

app.put("/api/courses/:id", wrap(async (req, res) => {
  const code = req.params.id;
  const ancien = await col("courses").findOne({ _id: code });
  if (!ancien) return res.status(404).json({ erreur: "Cours introuvable" });
  let champs;
  try { champs = await champsCours(req.body); } catch (e) { return res.status(400).json({ erreur: e.message }); }
  await col("courses").updateOne({ _id: code }, { $set: champs });

  const intitule = champs.intitule || ancien.intitule;
  const enseignant = champs.enseignant || ancien.enseignant;

  // Mise à jour des copies dénormalisées chez les enseignants…
  await col("teachers").updateMany({ "coursEnseignes.code": code }, { $pull: { coursEnseignes: { code } } });
  await col("teachers").updateOne({ _id: enseignant.id }, { $push: { coursEnseignes: { code, intitule } } });

  // …et dans les inscriptions des étudiants (arrayFilters)
  await col("students").updateMany(
    { "inscriptions.cours": code },
    { $set: { "inscriptions.$[i].intitule": intitule, "inscriptions.$[i].enseignant": enseignant.nom,
              ...(champs.semestre ? { "inscriptions.$[i].semestre": champs.semestre } : {}) } },
    { arrayFilters: [{ "i.cours": code }] }
  );
  // …et dans les séances de l'emploi du temps
  await col("seances").updateMany({ "cours.code": code },
    { $set: { "cours.intitule": intitule, enseignant: { id: enseignant.id, nom: enseignant.nom } } });
  res.json({ message: "Cours modifié" });
}));

app.delete("/api/courses/:id", wrap(async (req, res) => {
  const code = req.params.id;
  const nb = await col("students").countDocuments({ "inscriptions.cours": code });
  const nbSeances = await col("seances").countDocuments({ "cours.code": code });
  if (nbSeances > 0) return res.status(400).json({ erreur: `Impossible : ${nbSeances} séance(s) de ce cours sont planifiées. Supprime-les d'abord de l'emploi du temps.` });
  if (nb > 0) return res.status(400).json({ erreur: `Impossible : ${nb} étudiant(s) sont inscrits à ce cours. Désinscris-les d'abord.` });
  const r = await col("courses").deleteOne({ _id: code });
  if (!r.deletedCount) return res.status(404).json({ erreur: "Cours introuvable" });
  await col("teachers").updateMany({}, { $pull: { coursEnseignes: { code } } });
  res.json({ message: "Cours supprimé" });
}));

// =====================================================================
// ENSEIGNANTS
// =====================================================================
app.get("/api/teachers", wrap(async (req, res) => {
  const profs = await col("teachers").aggregate([
    { $lookup: { from: "students", localField: "coursEnseignes.code", foreignField: "inscriptions.cours",
                 as: "_etudiants", pipeline: [{ $project: { _id: 1 } }] } },
    { $addFields: { nbCours: { $size: { $ifNull: ["$coursEnseignes", []] } }, nbEtudiants: { $size: "$_etudiants" } } },
    { $project: { _etudiants: 0 } },
    { $sort: { nom: 1 } }
  ]).toArray();
  res.json(profs);
}));

app.get("/api/teachers/:id", wrap(async (req, res) => {
  const prof = await col("teachers").findOne({ _id: req.params.id });
  if (!prof) return res.status(404).json({ erreur: "Enseignant introuvable" });
  prof.cours = await col("courses").aggregate([
    { $match: { "enseignant.id": prof._id } }, ...statsDuCours, { $sort: { semestre: 1 } }
  ]).toArray();
  res.json(prof);
}));

const champsEnseignant = (b) => sansVides({
  nom: b.nom?.trim(), prenom: b.prenom?.trim(), grade: b.grade, departement: b.departement,
  specialite: b.specialite, dateRecrutement: b.dateRecrutement ? new Date(b.dateRecrutement) : undefined
});

app.post("/api/teachers", wrap(async (req, res) => {
  const b = req.body;
  const prof = {
    _id: await prochainId("teachers", "T", 2),
    ...champsEnseignant(b),
    contact: sansVides({ email: b.email?.trim().toLowerCase(), telephone: b.telephone || undefined, bureau: b.bureau || undefined }),
    coursEnseignes: []
  };
  await col("teachers").insertOne(prof);
  res.status(201).json(prof);
}));

app.put("/api/teachers/:id", wrap(async (req, res) => {
  const b = req.body;
  const set = { ...champsEnseignant(b) };
  if (b.email !== undefined) set["contact.email"] = b.email.trim().toLowerCase();
  if (b.telephone !== undefined) set["contact.telephone"] = b.telephone;
  if (b.bureau !== undefined) set["contact.bureau"] = b.bureau;
  const r = await col("teachers").findOneAndUpdate({ _id: req.params.id }, { $set: set }, { returnDocument: "after" });
  const prof = r && r.value !== undefined ? r.value : r;   // compatibilité versions du driver
  if (!prof) return res.status(404).json({ erreur: "Enseignant introuvable" });

  // Le nom de l'enseignant est recopié dans courses et students : on garde tout cohérent
  const nomComplet = `${prof.nom} ${prof.prenom}`;
  const codes = (prof.coursEnseignes || []).map((c) => c.code);
  await col("courses").updateMany({ "enseignant.id": prof._id }, { $set: { "enseignant.nom": nomComplet } });
  if (codes.length) {
    await col("students").updateMany(
      { "inscriptions.cours": { $in: codes } },
      { $set: { "inscriptions.$[i].enseignant": nomComplet } },
      { arrayFilters: [{ "i.cours": { $in: codes } }] }
    );
  }
  await col("seances").updateMany({ "enseignant.id": prof._id }, { $set: { "enseignant.nom": nomComplet } });
  res.json({ message: "Enseignant modifié" });
}));

app.delete("/api/teachers/:id", wrap(async (req, res) => {
  const nb = await col("courses").countDocuments({ "enseignant.id": req.params.id });
  if (nb > 0) return res.status(400).json({ erreur: `Impossible : cet enseignant est responsable de ${nb} cours. Réattribue-les d'abord.` });
  const r = await col("teachers").deleteOne({ _id: req.params.id });
  if (!r.deletedCount) return res.status(404).json({ erreur: "Enseignant introuvable" });
  res.json({ message: "Enseignant supprimé" });
}));

// =====================================================================
// STATISTIQUES ($facet + $bucket)
// =====================================================================
app.get("/api/stats", wrap(async (req, res) => {
  const filtre = req.query.filiere ? { filiere: req.query.filiere } : {};
  const [nbEtudiants, nbEnseignants, nbCours] = await Promise.all([
    col("students").countDocuments(filtre),
    col("teachers").countDocuments(),
    col("courses").countDocuments()
  ]);

  const [f] = await col("students").aggregate([
    { $match: filtre },
    ...enrichirEtudiant,
    { $match: { moyenne: { $ne: null } } },
    { $facet: {
        global: [{ $group: { _id: null, moyenne: { $avg: "$moyenne" }, n: { $sum: 1 },
                             admis: { $sum: { $cond: [{ $gte: ["$moyenne", 10] }, 1, 0] } } } }],
        classement: [{ $sort: { moyenne: -1 } },
                     { $project: { nom: 1, prenom: 1, filiere: 1, niveau: 1, moyenne: 1, creditsValides: 1, creditsTotal: 1 } }],
        parFiliere: [{ $group: { _id: "$filiere", nb: { $sum: 1 }, moyenne: { $avg: "$moyenne" },
                                 admis: { $sum: { $cond: [{ $gte: ["$moyenne", 10] }, 1, 0] } } } },
                     { $sort: { _id: 1 } }],
        parNiveau: [{ $group: { _id: "$niveau", nb: { $sum: 1 }, moyenne: { $avg: "$moyenne" } } }, { $sort: { _id: 1 } }],
        parGenre: [{ $group: { _id: "$genre", nb: { $sum: 1 } } }],
        distribution: [{ $bucket: { groupBy: "$moyenne", boundaries: [0, 6, 8, 10, 12, 14, 16, 20.01], default: "autre",
                                    output: { nb: { $sum: 1 } } } }]
    } }
  ]).toArray();

  const parCours = await col("students").aggregate([
    { $match: filtre },
    { $unwind: "$inscriptions" },
    { $project: { cours: "$inscriptions.cours", m: moyenneCours("$inscriptions") } },
    { $group: { _id: "$cours", moyenne: { $avg: "$m" }, inscrits: { $sum: 1 },
                admis: { $sum: { $cond: [{ $gte: ["$m", 10] }, 1, 0] } } } },
    { $project: { moyenne: { $round: ["$moyenne", 2] }, inscrits: 1, admis: 1,
                  tauxReussite: { $round: [{ $multiply: [{ $divide: ["$admis", "$inscrits"] }, 100] }, 0] } } },
    { $sort: { moyenne: -1 } }
  ]).toArray();

  const g = f.global[0] || { moyenne: 0, n: 0, admis: 0 };
  const arrondi = (x) => Math.round((x || 0) * 100) / 100;
  res.json({
    nbEtudiants, nbEnseignants, nbCours,
    moyenneGenerale: arrondi(g.moyenne),
    tauxReussite: g.n ? Math.round((g.admis / g.n) * 100) : 0,
    classement: f.classement,
    parFiliere: f.parFiliere.map((x) => ({ ...x, moyenne: arrondi(x.moyenne), tauxReussite: Math.round((x.admis / x.nb) * 100) })),
    parNiveau: f.parNiveau.map((x) => ({ ...x, moyenne: arrondi(x.moyenne) })),
    parGenre: f.parGenre,
    distribution: f.distribution,
    parCours
  });
}));

// =====================================================================
// PLANIFICATION : SALLES
// =====================================================================
const CRENEAUX_SEMAINE = JOURS.length * CRENEAUX.length - 2;   // le samedi après-midi est libre
const erreur = (status, message) => Object.assign(new Error(message), { status });

app.get("/api/salles", wrap(async (req, res) => {
  const filtre = req.query.type ? { type: req.query.type } : {};
  const salles = await col("salles").aggregate([
    { $match: filtre },
    { $lookup: { from: "seances", localField: "_id", foreignField: "salle.id", as: "_s", pipeline: [{ $project: { _id: 1 } }] } },
    { $addFields: {
        nbSeances: { $size: "$_s" },
        tauxOccupation: { $round: [{ $multiply: [{ $divide: [{ $size: "$_s" }, CRENEAUX_SEMAINE] }, 100] }, 0] }
    } },
    { $project: { _s: 0 } },
    { $sort: { type: 1, _id: 1 } }
  ]).toArray();
  res.json(salles);
}));

const champsSalle = (b) => sansVides({
  nom: b.nom?.trim(), type: b.type, batiment: b.batiment?.trim(), capacite: nombre(b.capacite),
  equipements: b.equipements !== undefined ? liste(b.equipements) : undefined
});

app.post("/api/salles", wrap(async (req, res) => {
  const code = String(req.body.code || "").trim().toUpperCase();
  if (!code) throw erreur(400, "Le code de la salle est obligatoire");
  const salle = { _id: code, ...champsSalle(req.body) };
  await col("salles").insertOne(salle);
  res.status(201).json(salle);
}));

app.put("/api/salles/:id", wrap(async (req, res) => {
  const champs = champsSalle(req.body);
  const r = await col("salles").updateOne({ _id: req.params.id }, { $set: champs });
  if (!r.matchedCount) throw erreur(404, "Salle introuvable");
  if (champs.nom) await col("seances").updateMany({ "salle.id": req.params.id }, { $set: { "salle.nom": champs.nom } });
  res.json({ message: "Salle modifiée" });
}));

app.delete("/api/salles/:id", wrap(async (req, res) => {
  const nb = await col("seances").countDocuments({ "salle.id": req.params.id });
  if (nb) throw erreur(400, `Impossible : ${nb} séance(s) ont lieu dans cette salle. Déplace-les d'abord.`);
  const r = await col("salles").deleteOne({ _id: req.params.id });
  if (!r.deletedCount) throw erreur(404, "Salle introuvable");
  res.json({ message: "Salle supprimée" });
}));

// =====================================================================
// PLANIFICATION : GROUPES
// =====================================================================
const statsGroupe = [
  { $lookup: { from: "students", localField: "_id", foreignField: "groupe", as: "_m", pipeline: [{ $project: { _id: 1 } }] } },
  { $lookup: { from: "seances", localField: "_id", foreignField: "groupes.id", as: "_s", pipeline: [{ $project: { _id: 1 } }] } },
  { $addFields: { effectif: { $size: "$_m" }, nbSeances: { $size: "$_s" } } },
  { $project: { _m: 0, _s: 0 } }
];

app.get("/api/groupes", wrap(async (req, res) => {
  const filtre = {};
  if (req.query.filiere) filtre.filiere = req.query.filiere;
  if (req.query.niveau) filtre.niveau = Number(req.query.niveau);
  const groupes = await col("groupes").aggregate([{ $match: filtre }, ...statsGroupe, { $sort: { filiere: 1, niveau: 1, numero: 1 } }]).toArray();
  res.json(groupes);
}));

app.get("/api/groupes/:id", wrap(async (req, res) => {
  const [groupe] = await col("groupes").aggregate([{ $match: { _id: req.params.id } }, ...statsGroupe]).toArray();
  if (!groupe) throw erreur(404, "Groupe introuvable");
  groupe.etudiants = await col("students").aggregate([
    { $match: { groupe: groupe._id } }, ...enrichirEtudiant,
    { $project: { nom: 1, prenom: 1, contact: 1, moyenne: 1, creditsValides: 1, creditsTotal: 1 } },
    { $sort: { nom: 1, prenom: 1 } }
  ]).toArray();
  res.json(groupe);
}));

app.post("/api/groupes", wrap(async (req, res) => {
  const filiere = req.body.filiere;
  const niveau = Number(req.body.niveau);
  if (!FILIERES[filiere] || !niveau) throw erreur(400, "Filière et niveau obligatoires");
  const [dernier] = await col("groupes").find({ filiere, niveau }).sort({ numero: -1 }).limit(1).toArray();
  const numero = dernier ? dernier.numero + 1 : 1;
  const groupe = { _id: `${filiere}${niveau}-G${numero}`, nom: `${filiere} ${niveau} – Groupe ${numero}`, filiere, niveau, numero, anneeUniversitaire: ANNEE };
  await col("groupes").insertOne(groupe);
  res.status(201).json(groupe);
}));

app.delete("/api/groupes/:id", wrap(async (req, res) => {
  const [nbEtu, nbSea] = await Promise.all([
    col("students").countDocuments({ groupe: req.params.id }),
    col("seances").countDocuments({ "groupes.id": req.params.id })
  ]);
  if (nbEtu) throw erreur(400, `Impossible : ${nbEtu} étudiant(s) sont dans ce groupe. Change-les de groupe d'abord.`);
  if (nbSea) throw erreur(400, `Impossible : ${nbSea} séance(s) sont planifiées pour ce groupe.`);
  const r = await col("groupes").deleteOne({ _id: req.params.id });
  if (!r.deletedCount) throw erreur(404, "Groupe introuvable");
  res.json({ message: "Groupe supprimé" });
}));

// =====================================================================
// PLANIFICATION : SÉANCES (emploi du temps)
// =====================================================================
app.get("/api/seances", wrap(async (req, res) => {
  const filtre = {};
  if (req.query.groupe) filtre["groupes.id"] = req.query.groupe;
  if (req.query.salle) filtre["salle.id"] = req.query.salle;
  if (req.query.enseignant) filtre["enseignant.id"] = req.query.enseignant;
  if (req.query.cours) filtre["cours.code"] = req.query.cours;
  res.json(await col("seances").find(filtre).sort({ debut: 1 }).toArray());
}));

// Construit une séance et vérifie : salle assez grande + aucun conflit (salle, enseignant, groupes)
async function preparerSeance(b, idExclu) {
  const type = b.type;
  if (!["CM", "TD", "TP"].includes(type)) throw erreur(400, "Type de séance invalide (CM, TD ou TP)");
  if (!JOURS.includes(b.jour)) throw erreur(400, "Jour invalide");
  let { debut, fin } = b;
  if (b.creneau !== undefined && b.creneau !== "") [debut, fin] = CRENEAUX[Number(b.creneau)] || [];
  if (!debut || !fin || debut >= fin) throw erreur(400, "Horaire invalide");

  const cours = await col("courses").findOne({ _id: b.cours });
  if (!cours) throw erreur(404, "Cours introuvable");
  const salle = await col("salles").findOne({ _id: b.salle });
  if (!salle) throw erreur(404, "Salle introuvable");
  const prof = b.enseignantId ? await col("teachers").findOne({ _id: b.enseignantId }) : null;
  const enseignant = prof ? { id: prof._id, nom: `${prof.nom} ${prof.prenom}` } : cours.enseignant;

  const groupesIds = liste(b.groupes);
  if (!groupesIds.length) throw erreur(400, "Choisis au moins un groupe");
  const groupes = await col("groupes").find({ _id: { $in: groupesIds } }).sort({ _id: 1 }).toArray();
  if (groupes.length !== groupesIds.length) throw erreur(400, "Groupe introuvable");

  // Capacité de la salle
  const effectif = await col("students").countDocuments({ groupe: { $in: groupesIds } });
  if (effectif > salle.capacite) {
    throw erreur(400, `${salle.nom} est trop petite : ${salle.capacite} places pour ${effectif} étudiants.`);
  }

  // Conflits : même jour, horaires qui se chevauchent, et même salle / même enseignant / un groupe en commun
  const conflits = await col("seances").find({
    _id: { $ne: idExclu },
    jour: b.jour,
    debut: { $lt: fin },
    fin: { $gt: debut },
    $or: [{ "salle.id": salle._id }, { "enseignant.id": enseignant.id }, { "groupes.id": { $in: groupesIds } }]
  }).toArray();

  if (conflits.length) {
    const details = conflits.map((c) => {
      const raisons = [];
      if (c.salle.id === salle._id) raisons.push(`la salle ${salle.nom} est occupée`);
      if (c.enseignant.id === enseignant.id) raisons.push(`${enseignant.nom} enseigne déjà`);
      const communs = c.groupes.filter((g) => groupesIds.includes(g.id)).map((g) => g.id);
      if (communs.length) raisons.push(`${communs.join(", ")} a déjà cours`);
      return `${raisons.join(", ")} (${c.type} ${c.cours.code} ${c.debut}–${c.fin})`;
    });
    throw erreur(409, `Conflit le ${b.jour} : ${details.join(" ; ")}.`);
  }

  return {
    type,
    cours: { code: cours._id, intitule: cours.intitule },
    enseignant,
    groupes: groupes.map((g) => ({ id: g._id, nom: g.nom })),
    salle: { id: salle._id, nom: salle.nom },
    jour: b.jour, debut, fin,
    semestre: cours.semestre
  };
}

app.post("/api/seances", wrap(async (req, res) => {
  const seance = { _id: await prochainId("seances", "SE", 4), ...(await preparerSeance(req.body, null)) };
  await col("seances").insertOne(seance);
  res.status(201).json(seance);
}));

app.put("/api/seances/:id", wrap(async (req, res) => {
  const seance = await preparerSeance(req.body, req.params.id);
  const r = await col("seances").updateOne({ _id: req.params.id }, { $set: seance });
  if (!r.matchedCount) throw erreur(404, "Séance introuvable");
  res.json({ message: "Séance modifiée" });
}));

app.delete("/api/seances/:id", wrap(async (req, res) => {
  const r = await col("seances").deleteOne({ _id: req.params.id });
  if (!r.deletedCount) throw erreur(404, "Séance introuvable");
  res.json({ message: "Séance supprimée" });
}));

// =====================================================================
async function start() {
  await client.connect();
  db = client.db("university_db");
  console.log("✅ Connecté à MongoDB");
  app.listen(3000, () => console.log("🚀 Serveur lancé sur http://localhost:3000"));
}
start().catch((err) => console.error("❌ Erreur :", err));
