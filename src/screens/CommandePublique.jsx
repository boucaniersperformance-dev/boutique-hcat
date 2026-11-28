import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ensureSupabaseSession, supabase } from '../supabaseClient'
import {
  CATEGORIES,
  categorieProduit,
  formatEuros,
  photosProduit,
} from '../constants.js'
import CommandeAjoutModal from '../components/CommandeAjoutModal.jsx'
import IntroVideo from '../components/IntroVideo.jsx'
import InstallerAppli from '../components/InstallerAppli.jsx'
import { estProduitGourde } from '../components/GourdePerso/poses.js'

// Même règle de détection que l'écran Vente (voir estProduitGourde dans
// GourdePerso/poses.js pour la gourde) : simple comparaison sur le nom,
// insensible à la casse.
const NOM_PRODUIT_PALET = 'Jeux du palet'
function estProduitPalet(produit) {
  return (produit?.nom || '').trim().toLowerCase() === NOM_PRODUIT_PALET.toLowerCase()
}

function telephoneValide(t) {
  return String(t || '').replace(/\D/g, '').length >= 10
}

function emailValide(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim())
}

function cleLigne(produitId, taille) {
  return `${produitId}__${taille || ''}`
}

// Motifs proposés dans le menu déroulant de la demande d'annulation. Avec
// « Autre », un champ texte libre apparaît pour préciser.
const MOTIFS_ANNULATION = [
  { valeur: 'deja_achete', libelle: 'Déjà acheté ailleurs' },
  { valeur: 'ne_veut_plus', libelle: 'Ne le veux plus' },
  { valeur: 'erreur_commande', libelle: 'Erreur de commande' },
  { valeur: 'autre', libelle: 'Autre' },
]

// Page publique « Commander un article » : accessible via un QR code,
// sans connexion ni code PIN. Un client scanne le code, parcourt le
// catalogue et dépose lui-même sa demande — exactement comme le ferait
// un(e) bénévole sur l'écran Commande, mais seul(e) et sans compte.
//
// Sécurité : la table `commandes` reste protégée par RLS (aucun accès
// direct) ; seule la fonction `enregistrer_commande_publique` — ouverte à
// une simple session anonyme — peut y écrire, avec ses propres
// vérifications et sa limite anti-abus côté base de données.
export default function CommandePublique() {
  // --- Session Supabase : une session anonyme suffit (même mécanisme que
  // pour le reste de l'appli), pas besoin d'identification.
  const [pret, setPret] = useState(false)
  const [erreurSession, setErreurSession] = useState(null)

  // Vidéo d'intro affichée à chaque ouverture de cette page (une au
  // hasard parmi trois) — voir IntroVideo.jsx. Le chargement du
  // catalogue continue en arrière-plan pendant qu'elle joue.
  const [introVisible, setIntroVisible] = useState(true)

  useEffect(() => {
    ensureSupabaseSession()
      .then(() => setPret(true))
      .catch((err) => {
        console.error(err)
        setErreurSession(
          "Impossible de contacter le serveur. Vérifie ta connexion internet et réessaie."
        )
      })
  }, [])

  // --- Catalogue ---
  const [produits, setProduits] = useState([])
  const [chargementProduits, setChargementProduits] = useState(true)
  const [erreurProduits, setErreurProduits] = useState(null)
  const [categoriesActives, setCategoriesActives] = useState(() =>
    Object.fromEntries(CATEGORIES.map((c) => [c.cle, true]))
  )
  const [recherche, setRecherche] = useState('')

  // Réglage « Gourde personnalisée » (onglet Produits, même source que le
  // reste de l'appli) : projet pas encore validé par le staff, donc on
  // part du principe qu'il est désactivé tant que la vraie valeur n'a pas
  // été chargée, pour ne jamais proposer l'article par erreur.
  const [gourdeActif, setGourdeActif] = useState(false)

  useEffect(() => {
    if (!pret) return
    let annule = false
    supabase
      .from('parametres_boutique')
      .select('gourde_active')
      .eq('id', 1)
      .single()
      .then(({ data, error }) => {
        if (annule || error || !data) return
        setGourdeActif(!!data.gourde_active)
      })
    return () => {
      annule = true
    }
  }, [pret])

  const chargerProduits = useCallback(async () => {
    setErreurProduits(null)
    const { data, error } = await supabase
      .from('produits')
      .select('*, variantes_produit(*), produit_photos(*)')
      .is('supprime_le', null)
      .is('archive_le', null)
      .order('ordre', { ascending: true })
    if (error) {
      setErreurProduits('Impossible de charger les articles. Vérifie ta connexion.')
    } else {
      setProduits(data || [])
    }
    setChargementProduits(false)
  }, [])

  useEffect(() => {
    if (pret) chargerProduits()
  }, [pret, chargerProduits])

  const produitsAffiches = useMemo(() => {
    const texte = recherche.trim().toLowerCase()
    return produits
      // « Jeux du palet » se joue en personne, au comptoir, avec un numéro
      // choisi sur place : ça n'a pas de sens de le précommander ici, donc
      // il est toujours retiré du catalogue de cette page publique, quel
      // que soit le réglage dans l'onglet Produits.
      .filter((p) => !estProduitPalet(p))
      // « Custom Gourde » suit le même réglage que partout ailleurs dans
      // l'appli (onglet Produits) : retiré du catalogue tant qu'il n'est
      // pas activé.
      .filter((p) => gourdeActif || !estProduitGourde(p))
      .filter((p) => categoriesActives[categorieProduit(p)])
      .filter((p) => !texte || p.nom.toLowerCase().includes(texte))
      .slice()
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }))
  }, [produits, categoriesActives, recherche, gourdeActif])

  function basculerCategorie(cle) {
    setCategoriesActives((etat) => ({ ...etat, [cle]: !etat[cle] }))
  }

  // --- Produit en cours de sélection (ouvre la modale taille/quantité) ---
  const [produitOuvert, setProduitOuvert] = useState(null)

  // --- Fiche client + lignes de la commande en cours de saisie ---
  const [nomClient, setNomClient] = useState('')
  const [prenomClient, setPrenomClient] = useState('')
  const [telephoneClient, setTelephoneClient] = useState('')
  const [emailClient, setEmailClient] = useState('')
  const [lignes, setLignes] = useState([])

  // Piège à robots : champ invisible pour un visiteur humain (masqué en
  // CSS), mais qu'un script de remplissage automatique de formulaire
  // repère et remplit souvent. S'il contient quoi que ce soit à l'envoi,
  // la demande est silencieusement ignorée côté serveur.
  const [piege, setPiege] = useState('')

  function ajouterLigne({ taille, quantite }) {
    const produit = produitOuvert
    setProduitOuvert(null)
    if (!produit) return
    setLignes((ls) => {
      const cle = cleLigne(produit.id, taille)
      const existante = ls.find((l) => l.cle === cle)
      if (existante) {
        return ls.map((l) =>
          l.cle === cle ? { ...l, quantite: l.quantite + quantite } : l
        )
      }
      return [
        ...ls,
        { cle, produit_id: produit.id, nom_produit: produit.nom, taille, quantite },
      ]
    })
  }

  function retirerLigne(cle) {
    setLignes((ls) => ls.filter((l) => l.cle !== cle))
  }

  const ficheClientComplete =
    nomClient.trim() !== '' &&
    prenomClient.trim() !== '' &&
    telephoneValide(telephoneClient) &&
    (emailClient.trim() === '' || emailValide(emailClient))
  const peutValider = ficheClientComplete && lignes.length > 0

  const [enregistrementEnCours, setEnregistrementEnCours] = useState(false)
  const [erreurEnvoi, setErreurEnvoi] = useState(null)
  const [messageSucces, setMessageSucces] = useState(null)
  const [numerosObtenus, setNumerosObtenus] = useState([])

  // --- Panier flottant : raccourci pour rejoindre directement le bouton
  // de validation, tout en bas de la page (après le long catalogue).
  const refBoutonEnregistrer = useRef(null)
  const totalArticlesPanier = useMemo(
    () => lignes.reduce((total, l) => total + l.quantite, 0),
    [lignes]
  )
  function allerAuRecapitulatif() {
    refBoutonEnregistrer.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  async function enregistrerCommande() {
    if (!peutValider) return
    setEnregistrementEnCours(true)
    setErreurEnvoi(null)
    setMessageSucces(null)
    setNumerosObtenus([])

    const { data, error } = await supabase.rpc('enregistrer_commande_publique', {
      p_lignes: lignes.map((l) => ({
        produit_id: l.produit_id,
        taille: l.taille,
        quantite: l.quantite,
      })),
      p_nom_client: nomClient.trim(),
      p_prenom_client: prenomClient.trim(),
      p_telephone_client: telephoneClient.trim(),
      p_piege: piege,
      p_email_client: emailClient.trim() || null,
    })

    setEnregistrementEnCours(false)

    if (error) {
      setErreurEnvoi(error.message || "L'enregistrement a échoué. Réessaie.")
      return
    }

    const resultat = Array.isArray(data) ? data[0] : data
    setLignes([])
    setNomClient('')
    setPrenomClient('')
    setTelephoneClient('')
    setEmailClient('')
    setNumerosObtenus(resultat?.numero_commande ? [resultat.numero_commande] : [])
    setMessageSucces(
      'Commande enregistrée ✓ — un(e) responsable du club te recontactera. Garde ce numéro, il te servira si tu dois faire une demande d\'annulation :'
    )
  }

  // --- Annulation d'une commande déjà déposée : le client ne peut pas
  // l'annuler lui-même, mais peut transmettre une demande (sa commande +
  // un motif) qu'un responsable acceptera ou refusera depuis l'appli.
  // Identification par téléphone : plus besoin de recopier le numéro de
  // commande, le client tape son téléphone et choisit dans la liste de
  // ses commandes récentes.
  const [annulationOuverte, setAnnulationOuverte] = useState(false)
  const [telephoneAnnulation, setTelephoneAnnulation] = useState('')
  const [rechercheEnCours, setRechercheEnCours] = useState(false)
  const [erreurRecherche, setErreurRecherche] = useState(null)
  const [commandesTrouvees, setCommandesTrouvees] = useState(null) // null = pas encore cherché
  const [commandeSelectionnee, setCommandeSelectionnee] = useState(null) // numero_commande
  const [motifAnnulation, setMotifAnnulation] = useState('')
  const [motifAutrePrecision, setMotifAutrePrecision] = useState('')
  const [envoiAnnulationEnCours, setEnvoiAnnulationEnCours] = useState(false)
  const [erreurAnnulation, setErreurAnnulation] = useState(null)
  const [messageSuccesAnnulation, setMessageSuccesAnnulation] = useState(null)

  async function rechercherCommandes() {
    if (!telephoneValide(telephoneAnnulation)) return
    setRechercheEnCours(true)
    setErreurRecherche(null)
    setCommandesTrouvees(null)
    setCommandeSelectionnee(null)
    const { data, error } = await supabase.rpc('lister_commandes_par_telephone', {
      p_telephone: telephoneAnnulation.trim(),
    })
    setRechercheEnCours(false)
    if (error) {
      setErreurRecherche(error.message || 'La recherche a échoué. Réessaie.')
      return
    }
    setCommandesTrouvees(data || [])
  }

  const motifFinal =
    motifAnnulation === 'autre'
      ? motifAutrePrecision.trim()
      : MOTIFS_ANNULATION.find((m) => m.valeur === motifAnnulation)?.libelle || ''

  const demandeAnnulationValide =
    !!commandeSelectionnee &&
    telephoneValide(telephoneAnnulation) &&
    motifAnnulation !== '' &&
    motifFinal !== ''

  async function envoyerDemandeAnnulation() {
    if (!demandeAnnulationValide) return
    setEnvoiAnnulationEnCours(true)
    setErreurAnnulation(null)
    setMessageSuccesAnnulation(null)
    const { error } = await supabase.rpc('demander_annulation_commande', {
      p_numero_commande: commandeSelectionnee,
      p_telephone: telephoneAnnulation.trim(),
      p_motif: motifFinal,
    })
    setEnvoiAnnulationEnCours(false)
    if (error) {
      setErreurAnnulation(error.message || "L'envoi a échoué. Réessaie.")
      return
    }
    setTelephoneAnnulation('')
    setCommandesTrouvees(null)
    setCommandeSelectionnee(null)
    setMotifAnnulation('')
    setMotifAutrePrecision('')
    setMessageSuccesAnnulation(
      'Demande transmise ✓ — un(e) responsable du club va l\'examiner.'
    )
  }

  // --- Onglet actif de la page : « Commander » (catalogue + fiche client,
  // comportement historique) ou « Suivi commande » (retrouver une commande
  // déjà déposée par numéro de téléphone, sans compte ni mot de passe).
  const [ongletActif, setOngletActif] = useState('commander')

  // --- Suivi commande : recherche par téléphone (même principe que la
  // recherche utilisée pour l'annulation, mais avec le statut complet).
  const [telephoneSuivi, setTelephoneSuivi] = useState('')
  const [rechercheSuiviEnCours, setRechercheSuiviEnCours] = useState(false)
  const [erreurRechercheSuivi, setErreurRechercheSuivi] = useState(null)
  const [commandesSuivi, setCommandesSuivi] = useState(null) // null = pas encore cherché

  async function rechercherSuivi() {
    if (!telephoneValide(telephoneSuivi)) return
    setRechercheSuiviEnCours(true)
    setErreurRechercheSuivi(null)
    setCommandesSuivi(null)
    const { data, error } = await supabase.rpc('suivre_commandes_par_telephone', {
      p_telephone: telephoneSuivi.trim(),
    })
    setRechercheSuiviEnCours(false)
    if (error) {
      setErreurRechercheSuivi(error.message || 'La recherche a échoué. Réessaie.')
      return
    }
    setCommandesSuivi(data || [])
  }

  // --- Idées de goodies (boîte à idées, page publique) : une suggestion
  // simple transmise aux responsables, sans compte ni mot de passe.
  const [descriptionIdee, setDescriptionIdee] = useState('')
  const [lienIdee, setLienIdee] = useState('')
  const [nomIdee, setNomIdee] = useState('')
  const [telephoneIdee, setTelephoneIdee] = useState('')
  const [envoiIdeeEnCours, setEnvoiIdeeEnCours] = useState(false)
  const [erreurIdee, setErreurIdee] = useState(null)
  const [messageSuccesIdee, setMessageSuccesIdee] = useState(null)

  async function envoyerIdee() {
    if (!descriptionIdee.trim()) return
    setEnvoiIdeeEnCours(true)
    setErreurIdee(null)
    setMessageSuccesIdee(null)
    const { error } = await supabase.rpc('proposer_idee_goodie', {
      p_description: descriptionIdee.trim(),
      p_lien: lienIdee.trim() || null,
      p_nom_client: nomIdee.trim() || null,
      p_telephone_client: telephoneIdee.trim() || null,
    })
    setEnvoiIdeeEnCours(false)
    if (error) {
      setErreurIdee(error.message || "L'envoi a échoué. Réessaie.")
      return
    }
    setDescriptionIdee('')
    setLienIdee('')
    setNomIdee('')
    setTelephoneIdee('')
    setMessageSuccesIdee('Merci, ton idée a bien été transmise aux responsables ✓')
  }

  if (introVisible) {
    return <IntroVideo onTerminer={() => setIntroVisible(false)} />
  }

  if (erreurSession) {
    return (
      <div className="login-ecran">
        <div className="login-carte">
          <h1>Connexion impossible</h1>
          <p className="erreur">{erreurSession}</p>
        </div>
      </div>
    )
  }

  if (!pret) {
    return <div className="chargement">Chargement…</div>
  }

  return (
    <div className="app">
      <InstallerAppli />

      <header className="entete">
        <div className="entete-titre">
          <img src="/logo.png" alt="" className="logo-entete" />
          Boutique HCAT — commander un article
        </div>
      </header>

      <main className="contenu">
        <div className="onglets-commande-publique">
          <button
            type="button"
            className={`onglet-bouton${ongletActif === 'commander' ? ' actif' : ''}`}
            onClick={() => setOngletActif('commander')}
          >
            🛍️ Commander
          </button>
          <button
            type="button"
            className={`onglet-bouton${ongletActif === 'suivi' ? ' actif' : ''}`}
            onClick={() => setOngletActif('suivi')}
          >
            📦 Suivi commande
          </button>
          <button
            type="button"
            className={`onglet-bouton${ongletActif === 'idees' ? ' actif' : ''}`}
            onClick={() => setOngletActif('idees')}
          >
            💡 Idées
          </button>
        </div>

        {ongletActif === 'suivi' && (
          <div className="bloc">
            <p style={{ color: 'var(--texte-clair)', marginBottom: 16 }}>
              Entre le numéro de téléphone utilisé lors de ta commande pour retrouver son
              statut (préparation et paiement).
            </p>
            <div className="champ" style={{ maxWidth: 280 }}>
              <label>Ton numéro de téléphone *</label>
              <input
                type="tel"
                value={telephoneSuivi}
                onChange={(e) => {
                  setTelephoneSuivi(e.target.value)
                  setCommandesSuivi(null)
                  setErreurRechercheSuivi(null)
                }}
                placeholder="06 12 34 56 78"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') rechercherSuivi()
                }}
              />
            </div>
            <button
              type="button"
              className="bouton-secondaire"
              style={{ marginTop: 10 }}
              disabled={!telephoneValide(telephoneSuivi) || rechercheSuiviEnCours}
              onClick={rechercherSuivi}
            >
              {rechercheSuiviEnCours ? 'Recherche…' : '🔍 Rechercher mes commandes'}
            </button>

            {erreurRechercheSuivi && <p className="erreur">{erreurRechercheSuivi}</p>}

            {commandesSuivi !== null && commandesSuivi.length === 0 && (
              <p style={{ color: 'var(--texte-clair)', marginTop: 10 }}>
                Aucune commande trouvée avec ce numéro de téléphone. Vérifie le numéro, ou
                contacte directement un(e) responsable du club.
              </p>
            )}

            {commandesSuivi !== null && commandesSuivi.length > 0 && (
              <div style={{ marginTop: 16, maxWidth: 520 }}>
                {commandesSuivi.map((c) => (
                  <div className="suivi-commande-carte" key={c.numero_commande}>
                    <div className="suivi-commande-entete">
                      <span className="suivi-commande-numero">{c.numero_commande}</span>
                      <span className="suivi-commande-date">
                        {new Date(c.created_at).toLocaleDateString('fr-FR')}
                      </span>
                    </div>
                    <div className="suivi-commande-articles">
                      {(c.lignes || []).map((l, i) => (
                        <div key={i}>
                          {l.nom_produit}
                          {l.taille ? ` (${l.taille})` : ''} ×{l.quantite}
                        </div>
                      ))}
                    </div>
                    <div className="suivi-commande-badges">
                      <span
                        className={`suivi-commande-badge ${c.statut === 'traitee' ? 'pret' : 'attente'}`}
                      >
                        {c.statut === 'traitee' ? '✓ Prête' : 'En préparation'}
                      </span>
                      <span
                        className={`suivi-commande-badge ${c.statut_paiement === 'payee' ? 'payee' : 'a-regler'}`}
                      >
                        {c.statut_paiement === 'payee' ? '✓ Payée' : 'À régler'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {ongletActif === 'idees' && (
          <div className="bloc">
            <p style={{ color: 'var(--texte-clair)', marginBottom: 16 }}>
              Une idée de goodie ou d'article que tu aimerais voir dans la boutique ? Décris-la
              ci-dessous — ta suggestion est transmise directement aux responsables du club.
            </p>
            <div className="champ">
              <label>Ton idée *</label>
              <textarea
                rows={4}
                value={descriptionIdee}
                onChange={(e) => setDescriptionIdee(e.target.value)}
                placeholder="Ex. : un bonnet aux couleurs du club, un porte-clés palet…"
              />
            </div>
            <div className="champ">
              <label>Lien (facultatif)</label>
              <input
                type="text"
                value={lienIdee}
                onChange={(e) => setLienIdee(e.target.value)}
                placeholder="Lien vers une photo ou un modèle similaire"
              />
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                gap: 12,
                maxWidth: 480,
              }}
            >
              <div className="champ">
                <label>Ton prénom (facultatif)</label>
                <input value={nomIdee} onChange={(e) => setNomIdee(e.target.value)} />
              </div>
              <div className="champ">
                <label>Ton téléphone (facultatif)</label>
                <input
                  type="tel"
                  value={telephoneIdee}
                  onChange={(e) => setTelephoneIdee(e.target.value)}
                  placeholder="06 12 34 56 78"
                />
              </div>
            </div>
            <p style={{ color: 'var(--texte-clair)', fontSize: '0.8rem', marginTop: -6, marginBottom: 16 }}>
              Laisser ton prénom et ton téléphone est facultatif — utile seulement si les
              responsables veulent te recontacter à ce sujet.
            </p>

            {erreurIdee && <p className="erreur">{erreurIdee}</p>}
            {messageSuccesIdee && (
              <p style={{ color: 'var(--vert)', fontWeight: 700 }}>{messageSuccesIdee}</p>
            )}

            <button
              type="button"
              className="bouton-principal"
              disabled={!descriptionIdee.trim() || envoiIdeeEnCours}
              onClick={envoyerIdee}
            >
              {envoiIdeeEnCours ? 'Envoi…' : 'Envoyer mon idée'}
            </button>
          </div>
        )}

        {ongletActif === 'commander' && (
        <>
        <div className="bloc">
          <p style={{ color: 'var(--texte-clair)', marginBottom: 8 }}>
            Pour un article qui n'est pas disponible tout de suite (taille
            épuisée, article pas sorti à ce match…) : note ta demande
            ci-dessous, un(e) responsable du club te recontactera.
          </p>
          <ul
            style={{
              color: 'var(--texte-clair)',
              margin: '0 0 16px',
              paddingLeft: 20,
              lineHeight: 1.5,
            }}
          >
            <li>
              <strong style={{ color: 'var(--bleu)' }}>Paiement uniquement à la récupération</strong>{' '}
              de l'article (jamais en ligne).
            </li>
            <li>
              <strong style={{ color: 'var(--bleu)' }}>Aucune livraison</strong> : l'article se
              récupère <strong style={{ color: 'var(--bleu)' }}>toujours lors d'un match des Boucaniers</strong>.
            </li>
            <li>
              <strong style={{ color: 'var(--bleu)' }}>Pas de délai précis de réception</strong> —
              on te recontactera dès qu'il est disponible.
            </li>
          </ul>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: 12,
              maxWidth: 680,
              marginBottom: 20,
            }}
          >
            <div className="champ">
              <label>Nom *</label>
              <input value={nomClient} onChange={(e) => setNomClient(e.target.value)} />
            </div>
            <div className="champ">
              <label>Prénom *</label>
              <input value={prenomClient} onChange={(e) => setPrenomClient(e.target.value)} />
            </div>
            <div className="champ">
              <label>N° téléphone *</label>
              <input
                type="tel"
                value={telephoneClient}
                onChange={(e) => setTelephoneClient(e.target.value)}
                placeholder="06 12 34 56 78"
              />
            </div>
            <div className="champ">
              <label>Email (facultatif)</label>
              <input
                type="email"
                value={emailClient}
                onChange={(e) => setEmailClient(e.target.value)}
                placeholder="toi@exemple.fr"
              />
            </div>
          </div>

          {emailClient.trim() !== '' && !emailValide(emailClient) && (
            <p className="erreur" style={{ marginTop: -12 }}>
              Adresse email incorrecte.
            </p>
          )}
          <p style={{ color: 'var(--texte-clair)', fontSize: '0.85rem', marginTop: -12, marginBottom: 16 }}>
            Si tu renseignes ton email, tu recevras un récapitulatif de ta commande avec son numéro.
          </p>

          {/* Piège à robots : laissé invisible pour un visiteur humain. */}
          <div
            style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px', overflow: 'hidden' }}
            aria-hidden="true"
          >
            <label htmlFor="site_internet">Laisser ce champ vide</label>
            <input
              id="site_internet"
              name="site_internet"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={piege}
              onChange={(e) => setPiege(e.target.value)}
            />
          </div>

          <h3 style={{ marginBottom: 10 }}>Article souhaité</h3>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
            <input
              type="text"
              placeholder="Rechercher un article…"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              style={{ maxWidth: 220 }}
            />
            {CATEGORIES.map((cat) => (
              <label className="filtre-case" key={cat.cle} style={{ display: 'inline-flex' }}>
                <input
                  type="checkbox"
                  checked={categoriesActives[cat.cle]}
                  onChange={() => basculerCategorie(cat.cle)}
                />
                {cat.label}
              </label>
            ))}
          </div>

          {chargementProduits && <p className="chargement">Chargement des articles…</p>}
          {erreurProduits && <p className="erreur">{erreurProduits}</p>}

          {!chargementProduits && !erreurProduits && (
            <div className="grille-produits">
              {produitsAffiches.length === 0 && (
                <p className="panier-vide">Aucun article ne correspond</p>
              )}
              {produitsAffiches.map((produit) => {
                const photos = photosProduit(produit)
                return (
                  <button
                    key={produit.id}
                    type="button"
                    className="produit-bouton"
                    onClick={() => setProduitOuvert(produit)}
                  >
                    <div className="produit-image">
                      {categorieProduit(produit) === 'enfant' && (
                        <span className="ruban-enfant">Enfant</span>
                      )}
                      {photos.length ? <img src={photos[0]} alt={produit.nom} /> : '🛍️'}
                    </div>
                    <div className="produit-nom">{produit.nom}</div>
                    {!produit.actif && (
                      <div style={{ fontSize: '0.7rem', color: 'var(--texte-clair)' }}>
                        Pas actuellement en vente
                      </div>
                    )}
                    <div className="produit-prix">{formatEuros(produit.prix)}</div>
                  </button>
                )
              })}
            </div>
          )}

          <h3 style={{ marginTop: 24, marginBottom: 10 }}>Récapitulatif</h3>
          {lignes.length === 0 ? (
            <p className="panier-vide">Aucun article ajouté pour l'instant</p>
          ) : (
            <div className="panier-lignes" style={{ maxWidth: 520 }}>
              {lignes.map((l) => (
                <div className="panier-ligne" key={l.cle}>
                  <div className="panier-ligne-info">
                    <span className="panier-ligne-nom">{l.nom_produit}</span>
                    <span className="panier-ligne-detail">
                      {l.taille ? `${l.taille} · ` : ''}Quantité : {l.quantite}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="bouton-icone"
                    title="Retirer cet article"
                    onClick={() => retirerLigne(l.cle)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          {erreurEnvoi && <p className="erreur">{erreurEnvoi}</p>}
          {messageSucces && (
            <div style={{ marginTop: 8 }}>
              <p style={{ color: 'var(--vert)', fontWeight: 700 }}>{messageSucces}</p>
              {numerosObtenus.length > 0 && (
                <ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>
                  {numerosObtenus.map((n) => (
                    <li key={n} style={{ fontWeight: 700, fontSize: '1.1rem' }}>
                      {n}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <button
            ref={refBoutonEnregistrer}
            className="bouton-principal"
            style={{ marginTop: 16 }}
            disabled={!peutValider || enregistrementEnCours}
            onClick={enregistrerCommande}
            title={
              !ficheClientComplete
                ? 'Renseigne le nom, le prénom et un numéro de téléphone valide'
                : lignes.length === 0
                  ? 'Ajoute au moins un article'
                  : undefined
            }
          >
            {enregistrementEnCours ? 'Enregistrement…' : 'Enregistrer ma demande'}
          </button>
        </div>

        {produitOuvert && (
          <CommandeAjoutModal
            produit={produitOuvert}
            onValider={ajouterLigne}
            onFermer={() => setProduitOuvert(null)}
          />
        )}

        {lignes.length > 0 && (
          <button
            type="button"
            className="bouton-panier-flottant"
            onClick={allerAuRecapitulatif}
            aria-label="Aller valider ma commande"
            title="Aller valider ma commande"
          >
            🛒<span className="panier-flottant-compte">{totalArticlesPanier}</span>
          </button>
        )}

        <div className="bloc" style={{ marginTop: 24 }}>
          <button
            type="button"
            className="bouton-secondaire"
            onClick={() => setAnnulationOuverte((v) => !v)}
          >
            {annulationOuverte ? '▾ Annuler une commande' : '▸ Annuler une commande'}
          </button>

          {annulationOuverte && (
            <div style={{ marginTop: 16, maxWidth: 480 }}>
              <p style={{ color: 'var(--texte-clair)' }}>
                Tu ne peux pas annuler toi-même une commande déjà déposée. Indique ton numéro de
                téléphone, choisis la commande concernée dans la liste, précise le motif, et ta
                demande sera transmise à un(e) responsable du club, qui l'acceptera ou la
                refusera.
              </p>
              <div className="champ">
                <label>Ton numéro de téléphone *</label>
                <input
                  type="tel"
                  value={telephoneAnnulation}
                  onChange={(e) => {
                    setTelephoneAnnulation(e.target.value)
                    setCommandesTrouvees(null)
                    setCommandeSelectionnee(null)
                    setErreurRecherche(null)
                    setMessageSuccesAnnulation(null)
                  }}
                  placeholder="06 12 34 56 78"
                />
              </div>
              <button
                type="button"
                className="bouton-secondaire"
                disabled={!telephoneValide(telephoneAnnulation) || rechercheEnCours}
                onClick={rechercherCommandes}
              >
                {rechercheEnCours ? 'Recherche…' : '🔍 Rechercher mes commandes'}
              </button>

              {erreurRecherche && <p className="erreur">{erreurRecherche}</p>}

              {commandesTrouvees !== null && commandesTrouvees.length === 0 && (
                <p style={{ color: 'var(--texte-clair)', marginTop: 10 }}>
                  Aucune commande trouvée avec ce numéro de téléphone. Vérifie le numéro, ou
                  contacte directement un(e) responsable du club.
                </p>
              )}

              {commandesTrouvees !== null && commandesTrouvees.length > 0 && (
                <div className="commande-recherche-liste">
                  {commandesTrouvees.map((c) => (
                    <button
                      type="button"
                      key={c.numero_commande}
                      className={
                        'commande-recherche-item' +
                        (commandeSelectionnee === c.numero_commande ? ' selectionnee' : '')
                      }
                      disabled={c.deja_demandee}
                      onClick={() => setCommandeSelectionnee(c.numero_commande)}
                    >
                      <span>
                        <strong>{c.articles || '—'}</strong>
                        <br />
                        <span style={{ fontSize: '0.78rem', color: 'var(--texte-clair)' }}>
                          {c.numero_commande} · {new Date(c.created_at).toLocaleDateString('fr-FR')}
                          {c.deja_demandee ? ' · Demande déjà envoyée' : ''}
                        </span>
                      </span>
                      {commandeSelectionnee === c.numero_commande && <span>✓</span>}
                    </button>
                  ))}
                </div>
              )}

              {commandeSelectionnee && (
                <>
                  <div className="champ">
                    <label>Motif *</label>
                    <select
                      value={motifAnnulation}
                      onChange={(e) => setMotifAnnulation(e.target.value)}
                    >
                      <option value="">— Choisir —</option>
                      {MOTIFS_ANNULATION.map((m) => (
                        <option key={m.valeur} value={m.valeur}>
                          {m.libelle}
                        </option>
                      ))}
                    </select>
                  </div>
                  {motifAnnulation === 'autre' && (
                    <div className="champ">
                      <label>Précise le motif *</label>
                      <input
                        type="text"
                        autoFocus
                        value={motifAutrePrecision}
                        onChange={(e) => setMotifAutrePrecision(e.target.value)}
                        placeholder="Ton motif…"
                      />
                    </div>
                  )}
                </>
              )}

              {erreurAnnulation && <p className="erreur">{erreurAnnulation}</p>}
              {messageSuccesAnnulation && (
                <p style={{ color: 'var(--vert)', fontWeight: 700 }}>{messageSuccesAnnulation}</p>
              )}
              {commandeSelectionnee && (
                <button
                  className="bouton-principal"
                  style={{ marginTop: 10 }}
                  disabled={!demandeAnnulationValide || envoiAnnulationEnCours}
                  onClick={envoyerDemandeAnnulation}
                >
                  {envoiAnnulationEnCours ? 'Envoi…' : 'Transmettre la demande'}
                </button>
              )}
            </div>
          )}
        </div>

        <p style={{ fontSize: '0.78rem', color: 'var(--texte-clair)', marginTop: 24, maxWidth: 680 }}>
          Les informations transmises ci-dessus (nom, prénom, téléphone, email si renseigné)
          sont utilisées uniquement par les Boucaniers HCAT pour traiter ta demande et, si tu
          as laissé ton email, t'envoyer la confirmation de ta commande — puis conservées 6
          mois maximum après traitement avant suppression automatique. Pour consulter, corriger
          ou faire supprimer ces informations avant ce délai, contacte un responsable du club.
        </p>
        </>
        )}
      </main>

      <footer className="pied-page">
        <img src="/logo-gb-kreation.png" alt="" className="logo-pied-page" />
        Site créé par GB-Kréation
      </footer>
    </div>
  )
}
