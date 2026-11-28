import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import {
  CATEGORIES,
  categorieProduit,
  formatEuros,
  photosProduit,
} from '../constants.js'
import CommandeAjoutModal from '../components/CommandeAjoutModal.jsx'
import PaiementModal from '../components/PaiementModal.jsx'

function telephoneValide(t) {
  return String(t || '').replace(/\D/g, '').length >= 10
}

function emailValide(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim())
}

function cleLigne(produitId, taille) {
  return `${produitId}__${taille || ''}`
}

// Écran « Commande » : n'importe quel bénévole peut y noter la demande
// d'un client pour un ou plusieurs articles pas disponibles tout de suite
// (taille épuisée, article pas sorti à ce match…) — nom/prénom/téléphone du
// client, puis les articles avec leur quantité, regroupés en une seule
// commande avec un seul numéro. Purement informatif : aucun lien avec le
// stock, c'est même tout l'intérêt de cette page.
//
// Le suivi des commandes déjà enregistrées (préparation, paiement, remise,
// demandes d'annulation, idées de goodies…), réservé aux responsables, vit
// sur son propre écran — voir SuiviCommande.jsx — pour ne pas noyer la
// simple prise de commande sous des encarts qui ne concernent pas tout le
// monde.
export default function Commande({ benevole }) {
  // --- Bouton "Remonter en haut" : apparaît dès qu'on a défilé un peu,
  // pratique sur cette page qui peut être longue (catalogue complet).
  const [afficherBoutonHaut, setAfficherBoutonHaut] = useState(false)
  useEffect(() => {
    function auScroll() {
      setAfficherBoutonHaut(window.scrollY > 300)
    }
    window.addEventListener('scroll', auScroll)
    return () => window.removeEventListener('scroll', auScroll)
  }, [])
  function remonterEnHaut() {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // --- Catalogue : tout le catalogue actif (non archivé, non supprimé),
  // qu'il soit ou non actuellement "mis en vente" — c'est justement pour
  // commander ce qui n'est pas disponible là, tout de suite.
  const [produits, setProduits] = useState([])
  const [chargementProduits, setChargementProduits] = useState(true)
  const [erreurProduits, setErreurProduits] = useState(null)
  const [categoriesActives, setCategoriesActives] = useState(() =>
    Object.fromEntries(CATEGORIES.map((c) => [c.cle, true]))
  )
  const [recherche, setRecherche] = useState('')

  const chargerProduits = useCallback(async () => {
    setErreurProduits(null)
    const { data, error } = await supabase
      .from('produits')
      .select('*, variantes_produit(*), produit_photos(*)')
      .is('supprime_le', null)
      .is('archive_le', null)
      .order('ordre', { ascending: true })
    if (error) {
      setErreurProduits(
        'Impossible de charger les produits. Vérifie ta connexion.'
      )
    } else {
      setProduits(data || [])
    }
    setChargementProduits(false)
  }, [])

  useEffect(() => {
    chargerProduits()
  }, [chargerProduits])

  // Même ordre d'affichage que l'écran Vente (goodies, puis adulte, puis
  // enfant, et au sein d'une catégorie l'ordre réglable depuis l'onglet
  // Produits) — plus l'ordre alphabétique, pour que le même article se
  // retrouve au même endroit sur les deux écrans.
  const ORDRE_CATEGORIES = { goodies: 0, adulte: 1, enfant: 2 }

  const produitsAffiches = useMemo(() => {
    const texte = recherche.trim().toLowerCase()
    return produits
      .filter((p) => categoriesActives[categorieProduit(p)])
      .filter((p) => !texte || p.nom.toLowerCase().includes(texte))
      .slice()
      .sort(
        (a, b) =>
          ORDRE_CATEGORIES[categorieProduit(a)] - ORDRE_CATEGORIES[categorieProduit(b)]
      )
  }, [produits, categoriesActives, recherche])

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

  // --- Encaissement immédiat à la création (le client paie tout de suite
  // au lieu d'attendre que la commande soit prête) : réutilise la même
  // modale de paiement, mais avec son propre état, indépendant de celui
  // du détail d'une commande déjà enregistrée (voir SuiviCommande.jsx).
  const [payerImmediatement, setPayerImmediatement] = useState(false)
  const [commandeCreeePourPaiement, setCommandeCreeePourPaiement] = useState(null)
  const [paiementCreationOuvert, setPaiementCreationOuvert] = useState(false)
  const [paiementCreationEnCours, setPaiementCreationEnCours] = useState(false)
  const [erreurPaiementCreation, setErreurPaiementCreation] = useState(null)

  // --- Panier flottant : raccourci pour rejoindre directement le
  // récapitulatif du panier (juste avant le catalogue).
  const refBoutonEnregistrer = useRef(null)
  const refRecapitulatif = useRef(null)
  const totalArticlesPanier = useMemo(
    () => lignes.reduce((total, l) => total + l.quantite, 0),
    [lignes]
  )
  function allerAuRecapitulatif() {
    refRecapitulatif.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function enregistrerCommande() {
    if (!peutValider) return
    setEnregistrementEnCours(true)
    setErreurEnvoi(null)
    setMessageSucces(null)

    const { data, error } = await supabase.rpc('enregistrer_commande', {
      p_benevole_id: benevole.id,
      p_lignes: lignes.map((l) => ({
        produit_id: l.produit_id,
        taille: l.taille,
        quantite: l.quantite,
      })),
      p_nom_client: nomClient.trim(),
      p_prenom_client: prenomClient.trim(),
      p_telephone_client: telephoneClient.trim(),
      p_email_client: emailClient.trim() || null,
    })

    setEnregistrementEnCours(false)

    if (error) {
      setErreurEnvoi(error.message || "L'enregistrement a échoué. Réessaie.")
      return
    }

    const creee = Array.isArray(data) ? data[0] : data
    const totalCommande = lignes.reduce((total, l) => {
      const produit = produits.find((p) => p.id === l.produit_id)
      return total + (produit ? produit.prix * l.quantite : 0)
    }, 0)
    const demandePaiementImmediat = payerImmediatement

    setLignes([])
    setNomClient('')
    setPrenomClient('')
    setTelephoneClient('')
    setEmailClient('')
    setPayerImmediatement(false)
    setMessageSucces('Commande enregistrée ✓')

    if (demandePaiementImmediat && creee?.id) {
      setCommandeCreeePourPaiement({
        id: creee.id,
        numero_commande: creee.numero_commande,
        total: totalCommande,
      })
      setErreurPaiementCreation(null)
      setPaiementCreationOuvert(true)
    }
  }

  // Encaissement juste après la création, si « Encaisser tout de suite » a
  // été coché — même RPC que l'encaissement depuis l'écran « Suivi de
  // commande ».
  async function validerPaiementCreation(mode, montantRecu) {
    if (!commandeCreeePourPaiement) return
    setPaiementCreationEnCours(true)
    setErreurPaiementCreation(null)
    const { error } = await supabase.rpc('marquer_commande_payee', {
      p_benevole_id: benevole.id,
      p_commande_id: commandeCreeePourPaiement.id,
      p_mode_paiement: mode,
      p_montant_recu: montantRecu,
    })
    setPaiementCreationEnCours(false)
    if (error) {
      setErreurPaiementCreation(error.message || "L'encaissement a échoué. Réessaie.")
      return
    }
    setPaiementCreationOuvert(false)
    setMessageSucces(`Commande ${commandeCreeePourPaiement.numero_commande} enregistrée et payée ✓`)
    setCommandeCreeePourPaiement(null)
  }

  return (
    <>
      <div className="bloc">
        <h2>Commande</h2>
        <p style={{ color: 'var(--texte-clair)' }}>
          Pour un ou plusieurs articles pas disponibles tout de suite (taille
          épuisée, article pas sorti à ce match…) : note la demande du
          client ci-dessous, elle sera recontactée par un(e) responsable.
        </p>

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
          <div className="champ" style={{ gridColumn: '1 / -1' }}>
            <label>Email du client (facultatif)</label>
            <input
              type="email"
              value={emailClient}
              onChange={(e) => setEmailClient(e.target.value)}
              placeholder="client@exemple.fr"
              style={{ width: '100%' }}
            />
          </div>
        </div>

        {emailClient.trim() !== '' && !emailValide(emailClient) && (
          <p className="erreur" style={{ marginTop: -12 }}>
            Adresse email incorrecte.
          </p>
        )}
        <p style={{ color: 'var(--texte-clair)', fontSize: '0.85rem', marginTop: -12, marginBottom: 16 }}>
          Si renseigné, le client reçoit automatiquement un récapitulatif de sa commande par email.
        </p>
      </div>

      <div className="bloc" style={{ marginTop: 32 }}>
        <h3 style={{ marginBottom: 10 }}>Objet de la commande</h3>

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

        <h3 ref={refRecapitulatif} style={{ marginTop: 0, marginBottom: 10, scrollMarginTop: 16 }}>
          Récapitulatif
        </h3>
        {lignes.length === 0 ? (
          <p className="panier-vide">Aucun article ajouté pour l'instant</p>
        ) : (
          <div className="panier-lignes" style={{ maxWidth: 520, marginBottom: 20 }}>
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
          <p style={{ color: 'var(--vert)', fontWeight: 700 }}>{messageSucces}</p>
        )}

        <label
          className="chk"
          style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontWeight: 600 }}
        >
          <input
            type="checkbox"
            checked={payerImmediatement}
            onChange={(e) => setPayerImmediatement(e.target.checked)}
          />
          💳 Encaisser tout de suite (le client paie maintenant)
        </label>

        <button
          ref={refBoutonEnregistrer}
          className="bouton-principal"
          style={{ marginTop: 10, marginBottom: 28 }}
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
          {enregistrementEnCours ? 'Enregistrement…' : 'Enregistrer la commande'}
        </button>

        <h3 style={{ marginBottom: 10 }}>Catalogue</h3>
        {chargementProduits && <p className="chargement">Chargement des produits…</p>}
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
          style={{ bottom: 84 }}
          onClick={allerAuRecapitulatif}
          aria-label="Aller valider la commande"
          title="Aller valider la commande"
        >
          🛒<span className="panier-flottant-compte">{totalArticlesPanier}</span>
        </button>
      )}

      {afficherBoutonHaut && (
        <button
          type="button"
          className="bouton-remonter"
          onClick={remonterEnHaut}
          aria-label="Remonter en haut de la page"
          title="Remonter en haut de la page"
        >
          ⬆️
        </button>
      )}

      {paiementCreationOuvert && commandeCreeePourPaiement && (
        <PaiementModal
          total={commandeCreeePourPaiement.total}
          enCours={paiementCreationEnCours}
          erreur={erreurPaiementCreation}
          onFermer={() => setPaiementCreationOuvert(false)}
          onValider={validerPaiementCreation}
        />
      )}
    </>
  )
}
