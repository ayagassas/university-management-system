# 🎓 UniManager – Système de gestion académique

Projet de fin de module NoSQL : gestion des étudiants, enseignants, cours, notes,
groupes, salles et emploi du temps avec **MongoDB**, **Node.js / Express** et un site web en JavaScript.

## Fonctionnalités
- Tableau de bord : statistiques, graphiques, taux de réussite
- Étudiants : fiche, inscriptions et notes (documents imbriqués), relevé de notes imprimable
- Cours et enseignants : fiches détaillées, statistiques, ajout, modification, suppression
- Classement : général, par filière, par niveau ou par promotion
- Planification : groupes, salles et emploi du temps avec détection des conflits

## Base de données (6 collections)
`students` · `teachers` · `courses` · `groupes` · `salles` · `seances`

## Installation
1. Installer Node.js et MongoDB
2. Installer les dépendances : `npm install`
3. Remplir la base : `node seed.js 25` (25 étudiants par promotion)
4. Lancer le serveur : `node server.js`
5. Ouvrir http://localhost:3000

## Technologies
MongoDB · Node.js · Express · HTML / CSS / JavaScript · Chart.js

## Auteurs
Aya Gassas & Ahmed Hasane – EMSI
