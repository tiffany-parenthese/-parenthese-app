"use strict";
// Parent'Hèse — « Atelier à fiches » (fonction serveur Vercel, réservée aux administrateurs).
// Deux actions : "chercher" (recherche web d'idées) et "rediger" (Claude prépare une fiche, enregistrée dans la table "fiches").
// Variable d'environnement à ajouter sur Vercel : ANTHROPIC_API_KEY  (facultatif : ANTHROPIC_MODEL).
const SUPABASE_URL = "https://mjmirwkfcjhqjlfxctrl.supabase.co";
const SUPABASE_KEY = "sb_publishable_PwHpivHx_VmouHcwUFgD5w_UbjY30T6"; // clé publique (la même que dans src/supabaseClient.ts)
const MODELE = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";

// ─────────────────────────── Listes autorisées ───────────────────────────
const RUBRIQUES = { diy: "Enfants & DIY", cuisine: "Cuisine", sport: "Sport & bien-être" };
const PLATEFORMES = ["Instagram", "TikTok", "Pinterest", "Facebook", "Autre site"];
const DUREES = ["Moins de 15 min", "Entre 15 et 30 min", "Entre 30 et 60 min", "1h à 2h", "2h+"];
const DIFFICULTES = ["Facile", "Moyen", "Difficile"];
const LIEUX = ["Intérieur", "Extérieur"];
const MOTIVATIONS = ["Fatigué", "Motivé"];
const CATEGORIES = ["Créatif", "Cuisine", "Nature", "Sport", "Calme", "Construction", "Jeu", "Musique", "Science", "Autre"];
const AGES = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "12+"];
const ADAPTATIONS = [
    "Ne nécessite pas de communication verbale",
    "Pas de contrainte de temps — l'enfant va à son rythme",
    "Peut se faire seul sans aide d'un adulte",
    "Peut s'arrêter et reprendre sans perdre le fil",
    "3 étapes maximum, facile à expliquer",
    "Ne nécessite pas de toucher des matières inconfortables",
    "Pas de contact physique imposé",
    "Pas de bruits forts ou soudains",
    "L'enfant voit ce qu'il crée (dessin, gâteau, construction...)",
    "Convient aux enfants qui ont du mal à rester assis",
    "Pas de frustration si le résultat n'est pas parfait",
    "L'enfant peut choisir comment faire à sa façon",
];
class Erreur extends Error {
}
// ─────────────────────────── Validation ───────────────────────────
const sansAccents = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
function dansListe(v, liste, champ) {
    const x = sansAccents(String(v ?? ""));
    const t = liste.find((l) => sansAccents(l) === x);
    if (!t)
        throw new Erreur(`Valeur non autorisée pour « ${champ} » : « ${String(v ?? "")} ». Possibles : ${liste.join(" | ")}.`);
    return t;
}
const liste = (v) => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : []);
const texte = (v, champ, obligatoire = true) => {
    const t = String(v ?? "").trim();
    if (obligatoire && !t)
        throw new Erreur(`Le champ « ${champ} » est vide.`);
    return t;
};
const sansNumero = (e) => e.replace(/^\s*(?:étape\s*)?\d+\s*[.)\-:]\s*/i, "").trim();
function age(v, champ) {
    let s = String(v ?? "").trim().toLowerCase().replace(/\s*ans?$/, "");
    if (/^\d+\+$/.test(s) && Number(s.slice(0, -1)) >= 12)
        s = "12+";
    if (/^\d+(\.\d+)?$/.test(s))
        s = String(Math.round(Number(s)));
    if (!AGES.includes(s))
        throw new Erreur(`Âge non autorisé pour « ${champ} » : « ${String(v ?? "")} » (0 à 12 ou 12+).`);
    return s;
}
const rang = (a) => (a === "12+" ? 13 : Number(a));
function validerFiche(brut, ctx) {
    if (!brut || typeof brut !== "object" || Array.isArray(brut))
        throw new Erreur("La réponse n'est pas une fiche (objet JSON attendu).");
    const f = brut.formulaire;
    if (!f || typeof f !== "object")
        throw new Erreur("Le bloc « formulaire » est absent.");
    const etapes = liste(brut.etapes).map(sansNumero).filter(Boolean);
    if (etapes.length < 4 || etapes.length > 9)
        throw new Erreur(`Il faut entre 4 et 9 étapes (reçu : ${etapes.length}).`);
    const materiel = liste(brut.materiel);
    const ageDe = age(f.ageDe, "ageDe"), ageA = age(f.ageA, "ageA");
    if (rang(ageA) < rang(ageDe))
        throw new Erreur(`L'âge maximum (${ageA}) est inférieur à l'âge minimum (${ageDe}).`);
    const dif = Number(brut.difficulte);
    if (![1, 2, 3].includes(dif))
        throw new Erreur("La difficulté doit être 1, 2 ou 3.");
    const demandees = new Set(liste(f.adaptations).map(sansAccents));
    const adaptations = ADAPTATIONS.filter((a) => demandees.has(sansAccents(a)));
    const pf = PLATEFORMES.find((p) => sansAccents(p) === sansAccents(ctx.source.plateforme)) ?? "Autre site";
    const titre = texte(brut.titre, "titre");
    return {
        id: ctx.id, titre, accroche: texte(brut.accroche, "accroche"), categorie: ctx.categorie,
        public: texte(brut.public, "public"), duree: texte(brut.duree, "duree"), difficulte: dif,
        budget: texte(brut.budget, "budget", false), materiel, etapes,
        astuces: liste(brut.astuces), variantes: liste(brut.variantes), motsCles: liste(brut.motsCles),
        source: { plateforme: pf, url: String(ctx.source.url || "").trim(), auteur: String(ctx.source.auteur || "").trim() },
        statut: "a_relire", origine: "auto", creeLe: new Date().toISOString(),
        formulaire: {
            titre: texte(f.titre || titre, "formulaire.titre"), description: texte(f.description, "formulaire.description"),
            duree: dansListe(f.duree, DUREES, "duree"), difficulte: dansListe(f.difficulte, DIFFICULTES, "difficulte"),
            lieu: dansListe(f.lieu, LIEUX, "lieu"), motivation: dansListe(f.motivation, MOTIVATIONS, "motivation"),
            categorie: dansListe(f.categorie, CATEGORIES, "categorie"), ageDe, ageA,
            materiel: materiel.join(", "), etapes: etapes.map((e, i) => `${i + 1}. ${e}`).join("\n"),
            adaptations, conseilTND: texte(f.conseilTND, "conseilTND", false),
        },
    };
}
// ─────────────────────────── Appel à Claude ───────────────────────────
function extraireJson(t) {
    const s = t.replace(/```(?:json)?/gi, "").trim();
    const d = s.search(/[\[{]/);
    if (d < 0)
        throw new Erreur("Claude n'a pas renvoyé de JSON.");
    const fin = s.lastIndexOf(s[d] === "{" ? "}" : "]");
    if (fin <= d)
        throw new Erreur("Le JSON renvoyé par Claude est incomplet.");
    try {
        return JSON.parse(s.slice(d, fin + 1));
    }
    catch {
        throw new Erreur("Le JSON renvoyé par Claude est invalide.");
    }
}
async function claude(corps) {
    const cle = process.env.ANTHROPIC_API_KEY;
    if (!cle)
        throw new Erreur("La clé ANTHROPIC_API_KEY n'est pas encore ajoutée dans Vercel (projet Parent'Hèse, Settings → Environment Variables).");
    const ctrl = new AbortController();
    const minuteur = setTimeout(() => ctrl.abort(), 52000);
    try {
        const r = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST", signal: ctrl.signal,
            headers: { "x-api-key": cle, "anthropic-version": "2023-06-01", "content-type": "application/json" },
            body: JSON.stringify({ model: MODELE, ...corps }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) {
            const m = String(j?.error?.message || "");
            if (r.status === 401)
                throw new Erreur("La clé ANTHROPIC_API_KEY est refusée par Anthropic. Vérifie-la dans Vercel.");
            if (r.status === 429)
                throw new Erreur("Anthropic demande de patienter. Réessaie dans une minute.");
            if (r.status === 529 || r.status === 503)
                throw new Erreur("Le service Claude est momentanément surchargé. Réessaie dans un instant.");
            if (/credit|billing/i.test(m))
                throw new Erreur("Le compte Anthropic n'a plus de crédit. Recharge-le sur console.anthropic.com (Billing).");
            throw new Erreur(`Erreur Claude (${r.status}) : ${m || "inconnue"}`);
        }
        return j;
    }
    catch (e) {
        if (e?.name === "AbortError")
            throw new Erreur("La recherche a pris trop de temps. Réessaie.");
        throw e;
    }
    finally {
        clearTimeout(minuteur);
    }
}
const textesDe = (rep) => (rep.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
const SYSTEME_FICHE = `Tu es l'assistante éditoriale d'un site d'activités pour enfants de 0 à 12 ans, destiné aux familles (dont des enfants neuroatypiques : TSA, TDAH, DYS).
Tu prépares une fiche d'activité prête à publier.

RÈGLES
- Rédige ENTIÈREMENT avec tes propres mots, en français simple et chaleureux. Ne recopie AUCUNE phrase de la source : tu t'en inspires seulement pour l'idée.
- Activités destinées aux enfants uniquement, avec un adulte présent si nécessaire.
- Valeurs réalistes et sûres : signale la sécurité (petits objets pour les moins de 3 ans, ciseaux, allergènes), la cuisson (l'adulte s'en charge), l'échauffement pour le sport.
- Entre 4 et 9 étapes concrètes, une action par étape, à l'impératif, sans numéro dans le texte.
- Adaptations : coche un libellé UNIQUEMENT s'il est vraiment vrai pour cette activité. En cas de doute, ne le coche pas. Libellés exacts de la liste.
- Réponds par UN SEUL objet JSON, sans texte autour.

FORMAT (toutes les clés obligatoires ; ne renvoie PAS id, statut, origine, source, categorie) :
{
  "titre": "...", "accroche": "1 à 2 phrases", "public": "ex. « 3-8 ans » ou « 4 portions »", "duree": "ex. « 25 min »",
  "difficulte": 1 | 2 | 3, "budget": "ex. « Moins de 5 € »",
  "materiel": ["..."], "etapes": ["..."], "astuces": ["..."], "variantes": ["..."], "motsCles": ["..."],
  "formulaire": {
    "titre": "...", "description": "2 à 3 phrases",
    "duree": ${JSON.stringify(DUREES)} (une valeur), "difficulte": ${JSON.stringify(DIFFICULTES)}, "lieu": ${JSON.stringify(LIEUX)},
    "motivation": ${JSON.stringify(MOTIVATIONS)}, "categorie": ${JSON.stringify(CATEGORIES)},
    "ageDe": un de ${JSON.stringify(AGES)}, "ageA": un de ${JSON.stringify(AGES)} (>= ageDe),
    "materiel": "matériel séparé par des virgules", "etapes": "une par ligne, « 1. … »",
    "adaptations": [libellés exacts], "conseilTND": "1 à 3 phrases concrètes pour un enfant TSA/TDAH/DYS"
  }
}
LISTE FERMÉE DES ADAPTATIONS :
${ADAPTATIONS.map((a) => `- ${a}`).join("\n")}`;
async function rediger(idee, fournisseurToken) {
    const categorie = String(idee?.categorie || "");
    if (!RUBRIQUES[categorie])
        throw new Erreur("Rubrique inconnue.");
    const titre = String(idee?.titre || "").trim().slice(0, 200);
    const url = String(idee?.url || "").trim();
    if (!titre && !idee?.resume)
        throw new Erreur("Indique au moins une idée.");
    if (url && !/^https?:\/\//i.test(url))
        throw new Erreur("Le lien doit commencer par http:// ou https://.");
    const consigne = `Rubrique : ${RUBRIQUES[categorie]}\nIdée : ${titre || "(voir résumé)"}\nPlateforme : ${idee?.plateforme || "non précisée"}\n${url ? `Lien : ${url}\n` : ""}Résumé de l'idée (à reformuler, jamais à recopier) :\n"""\n${String(idee?.resume || "(aucun)").slice(0, 3000)}\n"""`;
    const messages = [{ role: "user", content: consigne }];
    const id = `auto-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${Math.random().toString(36).slice(2, 8)}`;
    let derniere = "";
    for (let essai = 0; essai < 2; essai++) {
        const rep = await claude({ max_tokens: 3500, system: SYSTEME_FICHE, messages });
        const t = textesDe(rep);
        try {
            return validerFiche(extraireJson(t), { id, categorie, source: { plateforme: String(idee?.plateforme || "Autre site"), url, auteur: String(idee?.auteur || "") } });
        }
        catch (e) {
            if (!(e instanceof Erreur))
                throw e;
            derniere = e.message;
            messages.push({ role: "assistant", content: t || "{}" }, { role: "user", content: `Réponse refusée : ${e.message}\nRenvoie l'objet JSON complet corrigé, rien d'autre.` });
        }
    }
    throw new Erreur(`Claude n'a pas produit de fiche valide : ${derniere}`);
}
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
async function chercher(rubrique, deja, dejaUrls) {
    if (!RUBRIQUES[rubrique])
        throw new Erreur("Rubrique inconnue.");
    const maintenant = new Date();
    const mois = MOIS[Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", month: "numeric" }).format(maintenant)) - 1];
    const dateLongue = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full" }).format(maintenant);
    const theme = rubrique === "diy" ? "bricolage, activités manuelles et créatives" : rubrique === "cuisine" ? "recettes et cuisine à faire avec des enfants" : "sport, motricité, yoga, relaxation et bien-être pour enfants";
    const systeme = `Tu cherches de l'inspiration pour un site d'activités pour enfants de 0 à 12 ans, avec l'outil de recherche web.
- Trouve 2 idées récentes de ${theme}, publiées sur Instagram, TikTok, Pinterest ou Facebook (sinon sur un blog : plateforme "Autre site").
- De saison : nous sommes le ${dateLongue} (${mois}) ; tiens compte des fêtes et vacances scolaires françaises à venir.
- N'invente JAMAIS d'URL ni d'auteur : l'URL doit être une page réellement vue dans les résultats. Pas d'auteur connu : "".
- Activités sûres et réalistes pour des enfants.
- "resume" : 2 à 3 phrases avec tes propres mots (idée, matériel principal, âge conseillé), sans recopier la source.
- Évite les doublons avec : titres ${JSON.stringify(deja.slice(0, 200))} ; liens ${JSON.stringify(dejaUrls.slice(0, 200))}.
- Réponds uniquement par un tableau JSON : [{"titre":"...","plateforme":${JSON.stringify(PLATEFORMES)},"url":"https://...","auteur":"...","resume":"..."}]`;
    const messages = [{ role: "user", content: "Lance la recherche et donne-moi les 2 idées." }];
    let t = "";
    for (let tour = 0; tour < 3; tour++) {
        const rep = await claude({ max_tokens: 3000, system: systeme, messages, tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 4 }] });
        t = textesDe(rep);
        if (rep.stop_reason !== "pause_turn")
            break;
        messages.push({ role: "assistant", content: rep.content });
    }
    const brut = extraireJson(t);
    if (!Array.isArray(brut))
        throw new Erreur("La recherche n'a pas renvoyé de liste d'idées.");
    return brut
        .map((x) => ({ categorie: rubrique, titre: String(x?.titre || "").trim(), plateforme: String(x?.plateforme || "Autre site"), url: String(x?.url || "").trim(), auteur: String(x?.auteur || "").trim(), resume: String(x?.resume || "").trim() }))
        .filter((x) => x.titre && /^https?:\/\//i.test(x.url) && !dejaUrls.includes(x.url) && !deja.some((d) => sansAccents(d) === sansAccents(x.titre)))
        .slice(0, 2);
}
// ─────────────────────────── Supabase (avec la session de l'administratrice) ───────────────────────────
async function sb(chemin, token, init = {}) {
    return fetch(`${SUPABASE_URL}${chemin}`, { ...init, headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) } });
}
async function estAdmin(token) {
    const r = await sb("/rest/v1/rpc/admin_role_courant", token, { method: "POST", body: "{}" });
    if (!r.ok)
        return false;
    const role = await r.json().catch(() => null);
    return role === "super_admin" || role === "admin";
}
async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST")
        return res.status(405).json({ erreur: "Méthode non autorisée." });
    const token = String(req.headers?.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token)
        return res.status(401).json({ erreur: "Connecte-toi avec ton compte Parent'Hèse administrateur." });
    try {
        if (!(await estAdmin(token)))
            return res.status(403).json({ erreur: "Ce compte n'est pas administrateur de Parent'Hèse (ou la session a expiré : reconnecte-toi)." });
        const corps = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
        if (corps.action === "chercher") {
            const rubrique = String(corps.rubrique || "");
            const f = await sb("/rest/v1/fiches?select=titre,source_url&order=cree_le.desc&limit=500", token);
            const a = await sb("/rest/v1/activites?select=nom&limit=1000", token);
            const lignes = f.ok ? await f.json() : [];
            const acts = a.ok ? await a.json() : [];
            const titres = [...lignes.map((l) => l.titre), ...acts.map((l) => l.nom)].filter(Boolean);
            const urls = lignes.map((l) => l.source_url).filter(Boolean);
            return res.status(200).json({ idees: await chercher(rubrique, titres, urls) });
        }
        if (corps.action === "rediger") {
            const fiche = await rediger(corps.idee, async () => null);
            const ligne = { id: fiche.id, titre: fiche.titre, categorie: fiche.categorie, statut: fiche.statut, origine: corps.manuel ? "manuel" : "auto", source_url: fiche.source.url || null, cree_le: fiche.creeLe, data: { ...fiche, origine: corps.manuel ? "manuel" : "auto" } };
            const ins = await sb("/rest/v1/fiches", token, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(ligne) });
            if (!ins.ok) {
                const m = await ins.text();
                const pasCreee = /relation .*fiches.* does not exist|42P01|Could not find the table/i.test(m);
                return res.status(500).json({ erreur: pasCreee ? "La table « fiches » n'existe pas encore : lance le fichier atelier_fiches.sql dans Supabase (SQL Editor)." : `Fiche rédigée mais non enregistrée : ${m.slice(0, 200)}` });
            }
            return res.status(200).json({ fiche: { ...fiche, origine: ligne.origine } });
        }
        return res.status(400).json({ erreur: "Action inconnue." });
    }
    catch (e) {
        const message = e instanceof Erreur ? e.message : `Erreur inattendue : ${e?.message || "inconnue"}`;
        return res.status(e instanceof Erreur ? 502 : 500).json({ erreur: message });
    }
}

module.exports = handler;
module.exports.config = { maxDuration: 60 };
