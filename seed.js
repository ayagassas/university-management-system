// =====================================================================
// seed.js – Remplit la base university_db avec un jeu de données complet
// Lancer :  node seed.js
// ⚠️ Supprime et recrée les collections students, teachers, courses
// =====================================================================
const { MongoClient } = require("mongodb");

const URI = "mongodb://127.0.0.1:27017";
const DB_NAME = "university_db";
const ANNEE = "2026-2027";

// ---------- Générateur aléatoire reproductible (mêmes données à chaque lancement) ----------
let graine = 2026;
function rand() {
  graine |= 0; graine = (graine + 0x6d2b79f5) | 0;
  let t = Math.imul(graine ^ (graine >>> 15), 1 | graine);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const choix = (tab) => tab[Math.floor(rand() * tab.length)];
const gauss = () => { let u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const note = (base) => Math.round(Math.min(20, Math.max(0, base + gauss() * 2.2)) * 2) / 2; // arrondi au 0,5
const sansAccents = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z]/g, "").toLowerCase();

// ---------- Filières ----------
const FILIERES = {
  IIR: "Ingénierie Informatique et Réseaux",
  GC: "Génie Civil",
  GI: "Génie Industriel",
  GF: "Génie Financier"
};

// ---------- Enseignants ----------
const teachersBase = [
  ["T01", "Alami", "Mohamed", "Professeur de l'enseignement supérieur", "Informatique", "Bases de données", "B-104", 2012],
  ["T02", "Bennani", "Karim", "Professeur habilité", "Informatique", "Génie logiciel", "B-106", 2015],
  ["T03", "Tazi", "Salma", "Professeur de l'enseignement supérieur", "Réseaux et Télécoms", "Cybersécurité", "B-201", 2010],
  ["T04", "El Amrani", "Youssef", "Professeur habilité", "Informatique", "Intelligence artificielle", "B-108", 2017],
  ["T05", "Berrada", "Imane", "Professeur assistant", "Informatique", "Développement web", "B-110", 2021],
  ["T06", "Kettani", "Rachid", "Professeur de l'enseignement supérieur", "Génie Civil", "Structures et ouvrages", "C-012", 2008],
  ["T07", "Ziani", "Nadia", "Professeur habilité", "Mathématiques", "Mathématiques appliquées", "A-003", 2014],
  ["T08", "Lahlou", "Hicham", "Professeur de l'enseignement supérieur", "Génie Industriel", "Supply chain", "D-021", 2011],
  ["T09", "Sefrioui", "Leila", "Professeur habilité", "Finance", "Finance de marché", "D-030", 2016],
  ["T10", "Johnson", "Emily", "Professeur vacataire", "Langues et communication", "Anglais professionnel", "A-015", 2022]
];

// ---------- Cours : code, intitulé, crédits, semestre, niveau, filières, enseignant, chapitres ----------
const coursBase = [
  ["ALGO", "Algorithmique avancée", 4, "S5", 3, ["IIR"], "T04", ["Complexité", "Graphes", "Programmation dynamique"]],
  ["WEB", "Développement web", 4, "S5", 3, ["IIR"], "T05", ["HTML/CSS", "JavaScript", "Node.js"]],
  ["MATH", "Mathématiques pour l'ingénieur", 4, "S5", 3, ["IIR", "GC", "GI", "GF"], "T07", ["Analyse", "Algèbre linéaire", "Probabilités"]],
  ["STAT", "Statistiques appliquées", 4, "S5", 3, ["GI", "GF"], "T07", ["Statistique descriptive", "Tests", "Régression"]],
  ["RDM", "Résistance des matériaux", 5, "S5", 3, ["GC"], "T06", ["Contraintes", "Flexion", "Torsion"]],
  ["COMPTA", "Comptabilité générale", 4, "S5", 3, ["GF"], "T09", ["Bilan", "Compte de résultat", "Écritures"]],
  ["NOSQL", "Bases de données NoSQL", 4, "S7", 4, ["IIR"], "T01", ["MongoDB", "Neo4j", "Redis"]],
  ["JAVA", "Java avancé (JEE)", 5, "S7", 4, ["IIR"], "T02", ["Collections", "JDBC", "Spring"]],
  ["RES", "Réseaux informatiques", 4, "S7", 4, ["IIR"], "T03", ["TCP/IP", "Routage", "VLAN"]],
  ["GL", "Génie logiciel", 3, "S8", 4, ["IIR"], "T02", ["UML", "Scrum", "Tests"]],
  ["BA", "Béton armé", 5, "S7", 4, ["GC"], "T06", ["Matériaux", "Poutres", "Poteaux"]],
  ["TOPO", "Topographie", 3, "S7", 4, ["GC"], "T07", ["Nivellement", "GPS", "Implantation"]],
  ["LOG", "Logistique et supply chain", 4, "S7", 4, ["GI"], "T08", ["Stocks", "Transport", "Entrepôts"]],
  ["QUAL", "Gestion de la qualité", 3, "S8", 4, ["GI"], "T08", ["ISO 9001", "Six Sigma", "Audit"]],
  ["FIN", "Finance d'entreprise", 4, "S7", 4, ["GF"], "T09", ["Investissement", "Financement", "Valorisation"]],
  ["ANG", "Anglais professionnel", 2, "S8", 4, ["IIR", "GC", "GI", "GF"], "T10", ["Business English", "TOEIC", "Présentations"]],
  ["IA", "Intelligence artificielle", 4, "S9", 5, ["IIR"], "T04", ["Machine learning", "Réseaux de neurones", "NLP"]],
  ["SECU", "Sécurité des systèmes", 3, "S9", 5, ["IIR"], "T03", ["Cryptographie", "Pentest", "Pare-feu"]],
  ["ERP", "Systèmes ERP", 4, "S9", 5, ["GI", "IIR"], "T08", ["SAP", "Odoo", "Processus métier"]],
  ["OUV", "Ouvrages d'art", 5, "S9", 5, ["GC"], "T06", ["Ponts", "Fondations", "Calcul sismique"]],
  ["MARCH", "Marchés financiers", 4, "S9", 5, ["GF"], "T09", ["Actions", "Obligations", "Produits dérivés"]],
  ["MGT", "Management de projet", 3, "S9", 5, ["IIR", "GC", "GI", "GF"], "T08", ["Planification", "Risques", "Leadership"]]
];

const teacherNom = (t) => `${t[1]} ${t[2]}`;
const teacherById = Object.fromEntries(teachersBase.map((t) => [t[0], t]));

const courses = coursBase.map(([code, intitule, credits, semestre, niveau, filieres, tid, chapitres]) => ({
  _id: code,
  intitule,
  credits,
  semestre,
  niveau,
  filieres,
  enseignant: { id: tid, nom: teacherNom(teacherById[tid]) },  // document imbriqué
  volumeHoraire: { cours: credits * 6, td: credits * 4, tp: credits * 2 }, // document imbriqué
  chapitres
}));

const teachers = teachersBase.map(([id, nom, prenom, grade, departement, specialite, bureau, annee]) => ({
  _id: id,
  nom,
  prenom,
  grade,
  departement,
  specialite,
  dateRecrutement: new Date(`${annee}-09-01`),
  contact: {
    email: `${sansAccents(prenom)}.${sansAccents(nom)}@univ.ma`,
    telephone: "06" + String(10000000 + Math.floor(rand() * 89999999)),
    bureau
  },
  coursEnseignes: courses.filter((c) => c.enseignant.id === id).map((c) => ({ code: c._id, intitule: c.intitule }))
}));

// ---------- Étudiants ----------
const prenomsH = ["Youssef", "Hamza", "Omar", "Adam", "Mehdi", "Anas", "Ilyas", "Ayoub", "Othmane", "Zakaria", "Amine", "Reda", "Yassine", "Ismail", "Bilal", "Karim", "Saad", "Taha"];
const prenomsF = ["Yasmine", "Lina", "Nada", "Salma", "Imane", "Aya", "Meryem", "Hiba", "Sara", "Khadija", "Rania", "Ghita", "Douae", "Zineb", "Houda", "Malak", "Chaimae", "Kenza"];
const noms = ["Idrissi", "Alaoui", "Bennis", "Chraibi", "Fassi", "Ouali", "Amrani", "Berrada", "Benjelloun", "Sqalli", "Tahiri", "Lamrani", "Kabbaj", "Squalli", "Naciri", "Mansouri", "El Khattabi", "Ziani", "Rahmouni", "Haddad", "Bouzidi", "Cherkaoui", "Filali", "Guessous", "Hajji", "Jettou", "Lazrak", "Mernissi", "Ouazzani", "Raji"];
const villes = ["Kénitra", "Rabat", "Casablanca", "Salé", "Fès", "Meknès", "Tanger", "Marrakech", "Agadir", "Témara", "Mohammedia", "Oujda"];

const students = [];
const emails = new Set();
let compteur = 0;

function creerEtudiant(prenom, nom, genre, filiere, niveau, ville, niveauBase) {
  compteur++;
  const id = "E" + String(compteur).padStart(3, "0");
  let email = `${sansAccents(prenom)}.${sansAccents(nom)}@etu.univ.ma`;
  let n = 2;
  while (emails.has(email)) email = `${sansAccents(prenom)}.${sansAccents(nom)}${n++}@etu.univ.ma`;
  emails.add(email);

  const anneeNaissance = 2026 - 18 - niveau + Math.floor(rand() * 2);
  const inscriptions = courses
    .filter((c) => c.niveau === niveau && c.filieres.includes(filiere))
    .map((c) => ({                                           // tableau de documents imbriqués
      cours: c._id,
      intitule: c.intitule,
      semestre: c.semestre,
      anneeUniversitaire: ANNEE,
      enseignant: c.enseignant.nom,
      notes: { controle: note(niveauBase), examen: note(niveauBase - 0.5) }, // document imbriqué
      absences: Math.max(0, Math.round(gauss() * 2 + 2))
    }));

  return {
    _id: id,
    nom,
    prenom,
    genre,
    dateNaissance: new Date(`${anneeNaissance}-${String(1 + Math.floor(rand() * 12)).padStart(2, "0")}-${String(1 + Math.floor(rand() * 28)).padStart(2, "0")}`),
    filiere,
    niveau,
    anneeInscription: 2027 - niveau,
    contact: {                                               // document imbriqué
      email,
      telephone: "07" + String(10000000 + Math.floor(rand() * 89999999)),
      ville
    },
    inscriptions
  };
}

// L'auteur du projet en premier :)
students.push(creerEtudiant("Sami", "Eljouti", "M", "IIR", 4, "Kénitra", 14.5));

// Nombre d'étudiants par promotion (filière + niveau) : node seed.js 20
const PAR_PROMO = parseInt(process.argv.find((a) => /^\d+$/.test(a)), 10) || 6;

for (const filiere of Object.keys(FILIERES)) {
  for (const niveau of [3, 4, 5]) {
    const nb = filiere === "IIR" ? PAR_PROMO + 2 : PAR_PROMO;
    for (let k = 0; k < nb; k++) {
      if (filiere === "IIR" && niveau === 4 && k === 0) continue; // Sami est déjà en IIR 4
      const genre = rand() < 0.5 ? "M" : "F";
      const prenom = choix(genre === "M" ? prenomsH : prenomsF);
      const niveauBase = Math.min(17.5, Math.max(6, 12 + gauss() * 2.6)); // niveau de l'étudiant
      students.push(creerEtudiant(prenom, choix(noms), genre, filiere, niveau, choix(villes), niveauBase));
    }
  }
}

// =====================================================================
// PLANIFICATION : salles, groupes, séances
// =====================================================================
const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const CRENEAUX = [["08:30", "10:15"], ["10:30", "12:15"], ["14:00", "15:45"], ["16:00", "17:45"]];

// ---------- Salles ----------
const salles = [
  ["AMPHI-A", "Amphithéâtre Ibn Khaldoun", "Amphithéâtre", "Bloc A", 220, ["Vidéoprojecteur", "Sonorisation", "Tableau"]],
  ["AMPHI-B", "Amphithéâtre Al Khawarizmi", "Amphithéâtre", "Bloc A", 160, ["Vidéoprojecteur", "Sonorisation"]],
  ["A101", "Salle A101", "Salle de TD", "Bloc A", 40, ["Vidéoprojecteur", "Tableau blanc"]],
  ["A102", "Salle A102", "Salle de TD", "Bloc A", 40, ["Tableau blanc"]],
  ["A103", "Salle A103", "Salle de TD", "Bloc A", 36, ["Vidéoprojecteur", "Tableau blanc"]],
  ["B201", "Salle B201", "Salle de TD", "Bloc B", 40, ["Vidéoprojecteur", "Tableau interactif"]],
  ["B202", "Salle B202", "Salle de TD", "Bloc B", 36, ["Tableau blanc"]],
  ["C001", "Salle C001", "Salle de TD", "Bloc C", 45, ["Vidéoprojecteur", "Tables de dessin"]],
  ["D101", "Salle D101", "Salle de TD", "Bloc D", 40, ["Vidéoprojecteur"]],
  ["LAB-INFO1", "Laboratoire informatique 1", "Laboratoire", "Bloc B", 32, ["32 PC", "Vidéoprojecteur", "Serveur local"]],
  ["LAB-INFO2", "Laboratoire informatique 2", "Laboratoire", "Bloc B", 28, ["28 PC", "Vidéoprojecteur"]],
  ["LAB-RES", "Laboratoire réseaux", "Laboratoire", "Bloc B", 24, ["Routeurs Cisco", "Switchs", "Baies de brassage"]]
].map(([id, nom, type, batiment, capacite, equipements]) => ({ _id: id, nom, type, batiment, capacite, equipements }));

// ---------- Groupes (chaque promotion est divisée en groupes) ----------
const groupes = [];
const promos = {};
students.forEach((s) => (promos[`${s.filiere}${s.niveau}`] ??= []).push(s));
for (const [cle, membres] of Object.entries(promos)) {
  const nbGroupes = membres.length >= 45 ? 3 : 2;         // 2 groupes, 3 si la promo est très grande
  const { filiere, niveau } = membres[0];
  for (let n = 1; n <= nbGroupes; n++) {
    groupes.push({ _id: `${cle}-G${n}`, nom: `${filiere} ${niveau} – Groupe ${n}`, filiere, niveau, numero: n, anneeUniversitaire: ANNEE });
  }
  membres.forEach((s, i) => { s.groupe = `${cle}-G${(i % nbGroupes) + 1}`; });
}
const effectif = (ids) => students.filter((s) => ids.includes(s.groupe)).length;

// ---------- Séances : placement automatique sans conflit ----------
const seances = [];
const occupe = new Set();             // "salle:A101:Lundi:0", "groupe:IIR4-G1:Lundi:0", "prof:T01:Lundi:0"
let decalage = 0;

function placer({ type, cours, groupesIds, typeSalle }) {
  const taille = effectif(groupesIds);
  const candidates = salles.filter((s) => s.type === typeSalle && s.capacite >= taille);
  const prof = cours.enseignant.id;
  const nbSlots = JOURS.length * CRENEAUX.length;
  for (let t = 0; t < nbSlots; t++) {
    const slot = (t + decalage) % nbSlots;
    const jour = JOURS[Math.floor(slot / CRENEAUX.length)];
    const k = slot % CRENEAUX.length;
    if (jour === "Samedi" && k >= 2) continue;                    // pas de cours le samedi après-midi
    if (occupe.has(`prof:${prof}:${jour}:${k}`)) continue;
    if (groupesIds.some((g) => occupe.has(`groupe:${g}:${jour}:${k}`))) continue;
    // on prend la salle libre la moins utilisée, pour bien répartir l'occupation
    const salle = candidates
      .filter((s) => !occupe.has(`salle:${s._id}:${jour}:${k}`))
      .sort((x, y) => seances.filter((z) => z.salle.id === x._id).length - seances.filter((z) => z.salle.id === y._id).length)[0];
    if (!salle) continue;
    occupe.add(`prof:${prof}:${jour}:${k}`);
    occupe.add(`salle:${salle._id}:${jour}:${k}`);
    groupesIds.forEach((g) => occupe.add(`groupe:${g}:${jour}:${k}`));
    decalage += 5;                                                // étale les séances sur la semaine
    seances.push({
      _id: "SE" + String(seances.length + 1).padStart(4, "0"),
      type,
      cours: { code: cours._id, intitule: cours.intitule },                         // copies imbriquées
      enseignant: { id: prof, nom: cours.enseignant.nom },
      groupes: groupesIds.map((g) => ({ id: g, nom: groupes.find((x) => x._id === g).nom })),
      salle: { id: salle._id, nom: salle.nom },
      jour, debut: CRENEAUX[k][0], fin: CRENEAUX[k][1],
      semestre: cours.semestre
    });
    return true;
  }
  console.warn(`⚠️ Pas de créneau libre pour ${type} ${cours._id} (${groupesIds.join(", ")})`);
  return false;
}

const COURS_TP = ["ALGO", "WEB", "NOSQL", "JAVA", "RES", "IA", "SECU", "ERP"];
const groupesDuCours = (c) => groupes.filter((g) => g.niveau === c.niveau && c.filieres.includes(g.filiere)).map((g) => g._id);
// 1) Les cours magistraux (CM) d'abord : ils réunissent tous les groupes en amphithéâtre
for (const c of courses) {
  if (groupesDuCours(c).length) placer({ type: "CM", cours: c, groupesIds: groupesDuCours(c), typeSalle: "Amphithéâtre" });
}
// 2) Puis une séance de TD (salle de TD) ou de TP (laboratoire) par groupe
for (const c of courses) {
  const tp = COURS_TP.includes(c._id);
  for (const g of groupesDuCours(c)) {
    placer({ type: tp ? "TP" : "TD", cours: c, groupesIds: [g], typeSalle: tp ? "Laboratoire" : "Salle de TD" });
  }
}

// ---------- Validation de schéma ($jsonSchema) ----------
const noteSchema = { bsonType: "number", minimum: 0, maximum: 20, description: "Note entre 0 et 20" };

const validateurs = {
  students: {
    $jsonSchema: {
      bsonType: "object",
      required: ["nom", "prenom", "filiere", "niveau", "contact", "inscriptions"],
      properties: {
        nom: { bsonType: "string", minLength: 1 },
        prenom: { bsonType: "string", minLength: 1 },
        filiere: { enum: Object.keys(FILIERES) },
        niveau: { bsonType: "number", minimum: 1, maximum: 5 },
        groupe: { bsonType: ["string", "null"] },
        contact: {
          bsonType: "object",
          required: ["email"],
          properties: { email: { bsonType: "string", pattern: "^.+@.+\\..+$" } }
        },
        inscriptions: {
          bsonType: "array",
          items: {
            bsonType: "object",
            required: ["cours", "notes"],
            properties: {
              cours: { bsonType: "string" },
              notes: { bsonType: "object", properties: { controle: noteSchema, examen: noteSchema } }
            }
          }
        }
      }
    }
  },
  teachers: {
    $jsonSchema: {
      bsonType: "object",
      required: ["nom", "prenom", "grade", "contact"],
      properties: { contact: { bsonType: "object", required: ["email"] } }
    }
  },
  courses: {
    $jsonSchema: {
      bsonType: "object",
      required: ["intitule", "credits", "semestre", "enseignant"],
      properties: {
        credits: { bsonType: "number", minimum: 1, maximum: 10 },
        enseignant: { bsonType: "object", required: ["id", "nom"] }
      }
    }
  },
  salles: {
    $jsonSchema: {
      bsonType: "object",
      required: ["nom", "type", "capacite"],
      properties: {
        type: { enum: ["Amphithéâtre", "Salle de TD", "Laboratoire"] },
        capacite: { bsonType: "number", minimum: 1 }
      }
    }
  },
  groupes: {
    $jsonSchema: {
      bsonType: "object",
      required: ["nom", "filiere", "niveau", "numero"],
      properties: { filiere: { enum: Object.keys(FILIERES) } }
    }
  },
  seances: {
    $jsonSchema: {
      bsonType: "object",
      required: ["type", "cours", "enseignant", "groupes", "salle", "jour", "debut", "fin"],
      properties: {
        type: { enum: ["CM", "TD", "TP"] },
        jour: { enum: JOURS },
        debut: { bsonType: "string", pattern: "^\\d{2}:\\d{2}$" },
        fin: { bsonType: "string", pattern: "^\\d{2}:\\d{2}$" },
        groupes: { bsonType: "array", minItems: 1 }
      }
    }
  }
};

// ---------- Insertion ----------
async function main() {
  if (process.argv.includes("--dry-run")) {
    console.log({ etudiants: students.length, enseignants: teachers.length, cours: courses.length,
      inscriptions: students.reduce((s, e) => s + e.inscriptions.length, 0),
      salles: salles.length, groupes: groupes.length, seances: seances.length });
    console.log(JSON.stringify(seances[0], null, 2));
    return;
  }

  const client = new MongoClient(URI);
  await client.connect();
  const db = client.db(DB_NAME);
  console.log("✅ Connecté à MongoDB");

  for (const nom of ["students", "teachers", "courses", "salles", "groupes", "seances"]) {
    await db.collection(nom).drop().catch(() => {});        // ignore si la collection n'existe pas
    await db.createCollection(nom, { validator: validateurs[nom] });
  }

  await db.collection("teachers").insertMany(teachers);
  await db.collection("courses").insertMany(courses);
  await db.collection("students").insertMany(students);
  await db.collection("salles").insertMany(salles);
  await db.collection("groupes").insertMany(groupes);
  await db.collection("seances").insertMany(seances);

  await db.collection("students").createIndex({ groupe: 1 });
  await db.collection("seances").createIndex({ jour: 1, "salle.id": 1 });
  await db.collection("seances").createIndex({ jour: 1, "enseignant.id": 1 });
  await db.collection("seances").createIndex({ "groupes.id": 1, jour: 1 });
  await db.collection("groupes").createIndex({ filiere: 1, niveau: 1 });

  await db.collection("students").createIndex({ "contact.email": 1 }, { unique: true });
  await db.collection("students").createIndex({ "inscriptions.cours": 1 });
  await db.collection("students").createIndex({ filiere: 1, niveau: 1 });
  await db.collection("students").createIndex({ nom: 1, prenom: 1 });
  await db.collection("courses").createIndex({ "enseignant.id": 1 });
  await db.collection("teachers").createIndex({ "contact.email": 1 }, { unique: true });

  const nbIns = students.reduce((s, e) => s + e.inscriptions.length, 0);
  console.log(`📚 ${teachers.length} enseignants, ${courses.length} cours, ${students.length} étudiants, ${nbIns} inscriptions`);
  console.log(`🏫 ${salles.length} salles, ${groupes.length} groupes, ${seances.length} séances planifiées`);
  console.log("🔒 Validation de schéma et index créés");
  await client.close();
}

main().catch((err) => { console.error("❌ Erreur :", err); process.exit(1); });
