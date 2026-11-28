import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import {
  comparerTailles,
  formatEuros,
  CATEGORIES,
  categorieProduit,
  stockTotalProduit,
  AGES_ENFANT,
} from '../constants.js'
import RecadrageModal from '../components/RecadrageModal.jsx'
import { genererRapportStockPdf } from '../lib/rapportStock.js'
import { useFermetureRetour } from '../lib/useFermetureRetour.js'

const BUCKET_PHOTOS = 'produits-photos'

// Jeux de tailles standard enfant, pour les boutons "Âge précis" /
// "Tranche d'âge" qui ajoutent en un clic toutes les tailles manquantes
// de l'un ou l'autre système (voir appliquerTaillesStandard) — sans
// jamais toucher aux tailles déjà présentes sur le produit.
const TAILLES_ENFANT_AGE_PRECIS = ['6 ans', '8 ans', '10 ans', '12 ans']
const TAILLES_ENFANT_PLAGE_AGE = ['3-4 ans', '5-6 ans', '7-8 ans', '9-11 ans', '12-13 ans']

export default function AdminProduits({
  benevole,
  jeuPaletMode,
  onChangerJeuPaletMode,
  gourdeActif,
  onChangerGourdeActif,
}) {
  const [produits, setProduits] = useState([])
  const [modePaletEnCours, setModePaletEnCours] = useState(false)
  const [gourdeActifEnCours, setGourdeActifEnCours] = useState(false)
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState(null)
  const [messages, setMessages] = useState({})
  const [enTransfert, setEnTransfert] = useState({})

  const [recadrage, setRecadrage] = useState(null) // { produit, fichier, cible: 'principale' | 'supplementaire' }
  const [corbeilleOuverte, setCorbeilleOuverte] = useState(false)
  const [archiveOuverte, setArchiveOuverte] = useState(false)

  const [categoriesActives, setCategoriesActives] = useState(() =>
    Object.fromEntries(CATEGORIES.map((c) => [c.cle, true]))
  )

  const [ligneOuverte, setLigneOuverte] = useState(null)
  const [nomEdite, setNomEdite] = useState('')
  const [referenceEdite, setReferenceEdite] = useState('')
  const [delaiLivraisonEdite, setDelaiLivraisonEdite] = useState('')
  const [erreurEditionProduit, setErreurEditionProduit] = useState(null)
  const [actionEditionEnCours, setActionEditionEnCours] = useState(false)

  const [nouveauNom, setNouveauNom] = useState('')
  const [nouveauPrix, setNouveauPrix] = useState('')
  const [nouveauType, setNouveauType] = useState('sans_taille')
  const [creationEnCours, setCreationEnCours] = useState(false)
  const [erreurCreation, setErreurCreation] = useState(null)

  const [tailleAModifier, setTailleAModifier] = useState(null) // { produit, variante }
  const [nouvelleTailleTexte, setNouvelleTailleTexte] = useState('')
  const [erreurTaille, setErreurTaille] = useState(null)
  const [actionTailleEnCours, setActionTailleEnCours] = useState(false)

  // Produits pour lesquels un clic sur "Âge précis" / "Tranche d'âge" est
  // en cours (désactive les deux boutons le temps de l'ajout, pour éviter
  // un double-clic).
  const [applicationTailleEnCours, setApplicationTailleEnCours] = useState({})

  // Variantes (tailles) en cours de suppression, par id de variante —
  // désactive le bouton "×" correspondant le temps de la suppression.
  const [suppressionTailleEnCours, setSuppressionTailleEnCours] = useState({})

  const [produitAjoutTaille, setProduitAjoutTaille] = useState(null)
  const [nouvelleTailleAjout, setNouvelleTailleAjout] = useState('')
  const [erreurAjoutTaille, setErreurAjoutTaille] = useState(null)
  const [actionAjoutTailleEnCours, setActionAjoutTailleEnCours] = useState(false)

  const [impressionOuverte, setImpressionOuverte] = useState(false)
  const [selectionImpression, setSelectionImpression] = useState({})
  const [impressionEnCours, setImpressionEnCours] = useState(false)

  const [importOuvert, setImportOuvert] = useState(false)
  const [importLignes, setImportLignes] = useState([]) // [{ id, fichier, apercu, nomFichier, produitId, type }]
  const [importEnCours, setImportEnCours] = useState(false)
  const [importProgression, setImportProgression] = useState({ fait: 0, total: 0 })
  const [importResultats, setImportResultats] = useState(null) // { reussies, ignorees, echouees: [{nomFichier, raison}] }

  // La touche/geste "retour" du téléphone referme ces fenêtres au lieu de
  // faire quitter l'application (RecadrageModal gère déjà ce comportement
  // pour elle-même).
  useFermetureRetour(!!tailleAModifier, fermerModificationTaille)
  useFermetureRetour(impressionOuverte, fermerImpression)
  useFermetureRetour(!!produitAjoutTaille, fermerAjoutTaille)
  useFermetureRetour(importOuvert, fermerImport)

  const charger = useCallback(async () => {
    setErreur(null)
    const { data, error } = await supabase
      .from('produits')
      .select('*, variantes_produit(*), produit_photos(*)')
      .order('ordre', { ascending: true })
    if (error) {
      setErreur('Impossible de charger les produits.')
    } else {
      setProduits(data || [])
    }
    setChargement(false)
  }, [])

  useEffect(() => {
    charger()
  }, [charger])

  // Change le réglage du jeu du palet (voir le bloc "Jeu du palet"
  // ci-dessous) — répercuté immédiatement dans App.jsx via
  // onChangerJeuPaletMode, pour que l'onglet et le comportement de la
  // page Vente changent tout de suite sur cette tablette, sans recharger.
  async function changerModeJeuPalet(nouveauMode) {
    if (nouveauMode === jeuPaletMode || modePaletEnCours) return
    setModePaletEnCours(true)
    const { error } = await supabase.rpc('definir_jeu_palet_mode', {
      p_benevole_id: benevole.id,
      p_mode: nouveauMode,
    })
    setModePaletEnCours(false)
    if (error) {
      window.alert('Erreur lors du changement de réglage. Réessaie.')
      return
    }
    onChangerJeuPaletMode(nouveauMode)
  }

  // Change le réglage « Gourde personnalisée » (voir le bloc ci-dessous) —
  // même principe que changerModeJeuPalet : répercuté tout de suite dans
  // App.jsx via onChangerGourdeActif.
  async function changerGourdeActif(nouvelActif) {
    if (nouvelActif === gourdeActif || gourdeActifEnCours) return
    setGourdeActifEnCours(true)
    const { error } = await supabase.rpc('definir_gourde_actif', {
      p_benevole_id: benevole.id,
      p_actif: nouvelActif,
    })
    setGourdeActifEnCours(false)
    if (error) {
      window.alert('Erreur lors du changement de réglage. Réessaie.')
      return
    }
    onChangerGourdeActif(nouvelActif)
  }

  function parNomAlphabetique(a, b) {
    return a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' })
  }

  // Même regroupement que l'écran Vente (goodies, puis adulte, puis
  // enfant) : à catégorie égale, l'ordre de la colonne `ordre` est
  // conservé grâce au tri stable de Array.prototype.sort — c'est cet
  // ordre que les flèches ▲▼ modifient (voir deplacerProduit), pour que
  // la position affichée ici corresponde exactement à celle vue par les
  // bénévoles sur Vente et Commande.
  const ORDRE_CATEGORIES_ADMIN = { goodies: 0, adulte: 1, enfant: 2 }

  const produitsActifs = useMemo(
    () =>
      produits
        .filter(
          (p) =>
            !p.supprime_le &&
            !p.archive_le &&
            categoriesActives[categorieProduit(p)]
        )
        .slice()
        .sort(
          (a, b) =>
            ORDRE_CATEGORIES_ADMIN[categorieProduit(a)] - ORDRE_CATEGORIES_ADMIN[categorieProduit(b)]
        ),
    [produits, categoriesActives]
  )
  const produitsArchives = useMemo(
    () =>
      produits
        .filter((p) => !p.supprime_le && p.archive_le)
        .sort(parNomAlphabetique),
    [produits]
  )
  const produitsCorbeille = useMemo(
    () => produits.filter((p) => p.supprime_le).sort(parNomAlphabetique),
    [produits]
  )

  const comptesParCategorie = useMemo(() => {
    const compte = { adulte: 0, enfant: 0, goodies: 0 }
    produits
      .filter((p) => !p.supprime_le && !p.archive_le)
      .forEach((p) => {
        compte[categorieProduit(p)] += 1
      })
    return compte
  }, [produits])

  const toutesCategoriesActives = CATEGORIES.every((c) => categoriesActives[c.cle])

  function basculerCategorie(cle) {
    setCategoriesActives((etat) => ({ ...etat, [cle]: !etat[cle] }))
  }

  function basculerToutesCategories() {
    const nouvelEtat = !toutesCategoriesActives
    setCategoriesActives(
      Object.fromEntries(CATEGORIES.map((c) => [c.cle, nouvelEtat]))
    )
  }

  function afficherMessage(id, texte) {
    setMessages((m) => ({ ...m, [id]: texte }))
    setTimeout(() => {
      setMessages((m) => ({ ...m, [id]: null }))
    }, 2500)
  }

  async function sauvegarderProduit(produit, changements) {
    const nouveau = { ...produit, ...changements }
    const { error } = await supabase.rpc('modifier_produit', {
      p_benevole_id: benevole.id,
      p_produit_id: produit.id,
      p_prix: nouveau.prix,
      p_actif: nouveau.actif,
      p_photo_url: nouveau.photo_url,
    })
    if (error) {
      afficherMessage(produit.id, "Erreur d'enregistrement")
      return false
    }
    setProduits((liste) =>
      liste.map((p) => (p.id === produit.id ? nouveau : p))
    )
    afficherMessage(produit.id, 'Enregistré ✓')
    return true
  }

  // Réorganisation manuelle (flèches ▲▼) : échange la position (`ordre`)
  // du produit avec son voisin immédiat dans la MÊME catégorie — voir
  // deplacer_produit côté base. On recharge tout le catalogue après coup
  // plutôt que de rejouer le tri en local, pour rester simple et toujours
  // fidèle à ce que la base a réellement enregistré.
  const [deplacementEnCours, setDeplacementEnCours] = useState({})

  async function deplacerProduit(produit, direction) {
    setDeplacementEnCours((e) => ({ ...e, [produit.id]: true }))
    const { error } = await supabase.rpc('deplacer_produit', {
      p_benevole_id: benevole.id,
      p_produit_id: produit.id,
      p_direction: direction,
    })
    if (error) {
      afficherMessage(produit.id, 'Erreur de déplacement')
    }
    await charger()
    setDeplacementEnCours((e) => ({ ...e, [produit.id]: false }))
  }

  async function sauvegarderStock(variante, produitId, nouvelleValeur) {
    const valeur = Math.max(0, parseInt(nouvelleValeur, 10) || 0)
    const { error } = await supabase.rpc('modifier_stock', {
      p_benevole_id: benevole.id,
      p_variante_id: variante.id,
      p_stock_qty: valeur,
    })
    if (error) {
      afficherMessage(produitId, 'Erreur stock')
      return
    }
    setProduits((liste) =>
      liste.map((p) => {
        if (p.id !== produitId) return p
        return {
          ...p,
          variantes_produit: p.variantes_produit.map((v) =>
            v.id === variante.id ? { ...v, stock_qty: valeur } : v
          ),
        }
      })
    )
    afficherMessage(produitId, 'Stock mis à jour ✓')
  }

  // Seuil de réapprovisionnement : réglé taille par taille (certaines
  // tailles partent plus vite que d'autres), directement depuis le
  // champ à côté du stock de chaque taille — vide = pas d'alerte pour
  // cette taille. Le délai de livraison, lui, reste réglé une seule
  // fois pour tout l'article (voir enregistrerDelais ci-dessus).
  async function sauvegarderSeuilReappro(variante, produitId, nouvelleValeur) {
    const texte = String(nouvelleValeur).trim()
    const seuil = texte === '' ? null : Math.max(0, parseInt(texte, 10) || 0)
    const { error } = await supabase.rpc('definir_seuil_reappro', {
      p_benevole_id: benevole.id,
      p_variante_id: variante.id,
      p_seuil: seuil,
    })
    if (error) {
      afficherMessage(produitId, 'Erreur seuil')
      return
    }
    setProduits((liste) =>
      liste.map((p) => {
        if (p.id !== produitId) return p
        return {
          ...p,
          variantes_produit: p.variantes_produit.map((v) =>
            v.id === variante.id ? { ...v, seuil_reappro: seuil } : v
          ),
        }
      })
    )
    afficherMessage(produitId, 'Seuil mis à jour ✓')
  }

  // Âges du menu déroulant ("5 ans"..."12 ans") pas encore utilisés par ce
  // produit, pour éviter de proposer un doublon (rejeté de toute façon côté
  // base, mais autant ne pas le proposer). `tailleAConserver` permet de
  // garder l'âge actuel d'une déclinaison en cours de correction dans ses
  // propres options.
  function agesLibres(produit, tailleAConserver) {
    const utilisees = new Set(
      (produit.variantes_produit || [])
        .map((v) => v.taille)
        .filter((t) => t && t !== tailleAConserver)
    )
    return AGES_ENFANT.filter((age) => !utilisees.has(age))
  }

  function ouvrirModificationTaille(produit, variante) {
    setTailleAModifier({ produit, variante })
    setNouvelleTailleTexte(
      produit.jeu_tailles === 'enfant'
        ? AGES_ENFANT.includes(variante.taille)
          ? variante.taille
          : ''
        : variante.taille || ''
    )
    setErreurTaille(null)
  }

  function fermerModificationTaille() {
    if (actionTailleEnCours) return
    setTailleAModifier(null)
  }

  async function confirmerModificationTaille() {
    const nouvelle = nouvelleTailleTexte.trim()
    if (!nouvelle) {
      setErreurTaille('La taille ne peut pas être vide.')
      return
    }
    if (!window.confirm('Êtes-vous sûr de vouloir modifier la taille du produit ?')) {
      return
    }
    setActionTailleEnCours(true)
    setErreurTaille(null)
    const { variante, produit } = tailleAModifier
    const { error } = await supabase.rpc('renommer_taille_variante', {
      p_benevole_id: benevole.id,
      p_variante_id: variante.id,
      p_nouvelle_taille: nouvelle,
    })
    setActionTailleEnCours(false)
    if (error) {
      setErreurTaille(error.message || 'La correction a échoué.')
      return
    }
    setProduits((liste) =>
      liste.map((p) => {
        if (p.id !== produit.id) return p
        return {
          ...p,
          variantes_produit: p.variantes_produit.map((v) =>
            v.id === variante.id ? { ...v, taille: nouvelle } : v
          ),
        }
      })
    )
    setTailleAModifier(null)
    afficherMessage(produit.id, 'Taille corrigée ✓')
  }

  function ouvrirAjoutTaille(produit) {
    setProduitAjoutTaille(produit)
    const libres = agesLibres(produit, null)
    setNouvelleTailleAjout(produit.jeu_tailles === 'enfant' ? libres[0] || '' : '')
    setErreurAjoutTaille(null)
  }

  function fermerAjoutTaille() {
    if (actionAjoutTailleEnCours) return
    setProduitAjoutTaille(null)
  }

  async function confirmerAjoutTaille() {
    const nouvelle = nouvelleTailleAjout.trim()
    if (!nouvelle) {
      setErreurAjoutTaille('La taille ne peut pas être vide.')
      return
    }
    setActionAjoutTailleEnCours(true)
    setErreurAjoutTaille(null)
    const { error } = await supabase.rpc('ajouter_taille_variante', {
      p_benevole_id: benevole.id,
      p_produit_id: produitAjoutTaille.id,
      p_taille: nouvelle,
    })
    setActionAjoutTailleEnCours(false)
    if (error) {
      setErreurAjoutTaille(error.message || "L'ajout a échoué.")
      return
    }
    afficherMessage(produitAjoutTaille.id, 'Taille ajoutée ✓')
    setProduitAjoutTaille(null)
    charger()
  }

  // Supprime une taille (variante) d'un produit — notamment pour nettoyer
  // les doublons créés en testant les deux boutons "Âge précis" /
  // "Tranche d'âge". Les ventes déjà enregistrées pour cette taille ne
  // sont pas affectées (ventes_lignes.taille est un simple texte, sans
  // lien vers variantes_produit).
  async function supprimerTailleVariante(produit, variante) {
    if (suppressionTailleEnCours[variante.id]) return
    const stock = Number(variante.stock_qty) || 0
    const message =
      stock > 0
        ? `Supprimer la taille "${variante.taille}" ? Il reste ${stock} en stock pour cette taille — ce stock sera perdu.`
        : `Supprimer la taille "${variante.taille}" ?`
    if (!window.confirm(message)) return

    setSuppressionTailleEnCours((e) => ({ ...e, [variante.id]: true }))
    const { error } = await supabase.rpc('supprimer_taille_variante', {
      p_benevole_id: benevole.id,
      p_variante_id: variante.id,
    })
    setSuppressionTailleEnCours((e) => ({ ...e, [variante.id]: false }))
    if (error) {
      afficherMessage(produit.id, 'Erreur de suppression')
      return
    }
    afficherMessage(produit.id, 'Taille supprimée ✓')
    charger()
  }

  // Ajoute en un clic toutes les tailles manquantes du jeu standard choisi
  // ("6 ans, 8 ans, 10 ans, 12 ans" ou "3-4, 5-6, 7-8, 9-11, 12-13 ans"),
  // sans jamais toucher aux tailles déjà présentes sur le produit (ni leur
  // stock) — pratique pour passer d'un système à l'autre, ou simplement
  // compléter un produit créé avant que ce jeu de tailles n'existe.
  async function appliquerTaillesStandard(produit, mode) {
    if (applicationTailleEnCours[produit.id]) return
    const cible = mode === 'plage_age' ? TAILLES_ENFANT_PLAGE_AGE : TAILLES_ENFANT_AGE_PRECIS
    const dejaPresentes = new Set(
      (produit.variantes_produit || []).map((v) => v.taille).filter(Boolean)
    )
    const manquantes = cible.filter((taille) => !dejaPresentes.has(taille))
    if (manquantes.length === 0) {
      afficherMessage(produit.id, 'Déjà à jour ✓')
      return
    }
    setApplicationTailleEnCours((e) => ({ ...e, [produit.id]: true }))
    let echecs = 0
    for (const taille of manquantes) {
      const { error } = await supabase.rpc('ajouter_taille_variante', {
        p_benevole_id: benevole.id,
        p_produit_id: produit.id,
        p_taille: taille,
      })
      if (error) echecs += 1
    }
    setApplicationTailleEnCours((e) => ({ ...e, [produit.id]: false }))
    afficherMessage(
      produit.id,
      echecs > 0 ? `${manquantes.length - echecs}/${manquantes.length} taille(s) ajoutée(s)` : 'Tailles ajoutées ✓'
    )
    charger()
  }

  // `blob` est toujours l'image déjà recadrée et compressée en JPEG carré
  // par la modale de recadrage (voir RecadrageModal) : l'extension et le
  // type sont donc fixes, quelle que soit la photo d'origine envoyée.
  async function changerPhoto(produit, blob) {
    setEnTransfert((t) => ({ ...t, [produit.id]: true }))
    const chemin = `${produit.id}-${Date.now()}.jpg`
    const { error: erreurUpload } = await supabase.storage
      .from(BUCKET_PHOTOS)
      .upload(chemin, blob, { upsert: true, contentType: 'image/jpeg' })
    if (erreurUpload) {
      setEnTransfert((t) => ({ ...t, [produit.id]: false }))
      afficherMessage(produit.id, "Échec de l'envoi de la photo")
      return
    }
    const { data: urlPublique } = supabase.storage
      .from(BUCKET_PHOTOS)
      .getPublicUrl(chemin)
    await sauvegarderProduit(produit, { photo_url: urlPublique.publicUrl })
    setEnTransfert((t) => ({ ...t, [produit.id]: false }))
  }

  async function confirmerRecadrage(blob) {
    const { produit, cible } = recadrage
    setRecadrage(null)
    if (cible === 'supplementaire') {
      await ajouterPhotoSupplementaire(produit, blob)
    } else {
      await changerPhoto(produit, blob)
    }
  }

  function annulerRecadrage() {
    setRecadrage(null)
  }

  async function ajouterPhotoSupplementaire(produit, blob) {
    setEnTransfert((t) => ({ ...t, [produit.id]: true }))
    const chemin = `${produit.id}-extra-${Date.now()}.jpg`
    const { error: erreurUpload } = await supabase.storage
      .from(BUCKET_PHOTOS)
      .upload(chemin, blob, { upsert: true, contentType: 'image/jpeg' })
    if (erreurUpload) {
      setEnTransfert((t) => ({ ...t, [produit.id]: false }))
      afficherMessage(produit.id, "Échec de l'envoi de la photo")
      return
    }
    const { data: urlPublique } = supabase.storage
      .from(BUCKET_PHOTOS)
      .getPublicUrl(chemin)
    const { error } = await supabase.rpc('ajouter_photo_produit', {
      p_benevole_id: benevole.id,
      p_produit_id: produit.id,
      p_url: urlPublique.publicUrl,
    })
    setEnTransfert((t) => ({ ...t, [produit.id]: false }))
    if (error) {
      afficherMessage(produit.id, "Échec de l'ajout de la photo")
      return
    }
    afficherMessage(produit.id, 'Photo ajoutée ✓')
    charger()
  }

  async function supprimerPhotoSupplementaire(photo) {
    const { error } = await supabase.rpc('supprimer_photo_produit', {
      p_benevole_id: benevole.id,
      p_photo_id: photo.id,
    })
    if (error) return
    charger()
  }

  async function creerProduit(e) {
    e.preventDefault()
    setErreurCreation(null)
    if (!nouveauNom.trim()) {
      setErreurCreation('Le nom est obligatoire.')
      return
    }
    setCreationEnCours(true)
    const { error } = await supabase.rpc('ajouter_produit', {
      p_benevole_id: benevole.id,
      p_nom: nouveauNom.trim(),
      p_prix: parseFloat(nouveauPrix) || 0,
      p_necessite_taille: nouveauType !== 'sans_taille',
      p_jeu_tailles: nouveauType === 'sans_taille' ? null : nouveauType,
    })
    setCreationEnCours(false)
    if (error) {
      setErreurCreation("Erreur lors de la création du produit.")
      return
    }
    setNouveauNom('')
    setNouveauPrix('')
    setNouveauType('sans_taille')
    charger()
  }

  function ouvrirEdition(produit) {
    if (ligneOuverte === produit.id) {
      setLigneOuverte(null)
      return
    }
    setLigneOuverte(produit.id)
    setNomEdite(produit.nom)
    setReferenceEdite(produit.reference || '')
    setDelaiLivraisonEdite(
      produit.delai_livraison_jours != null ? String(produit.delai_livraison_jours) : ''
    )
    setErreurEditionProduit(null)
  }

  function fermerEdition() {
    setLigneOuverte(null)
  }

  async function renommerProduit(produit) {
    const nom = nomEdite.trim()
    if (!nom || nom === produit.nom) return
    setActionEditionEnCours(true)
    setErreurEditionProduit(null)
    const { error } = await supabase.rpc('renommer_produit', {
      p_benevole_id: benevole.id,
      p_produit_id: produit.id,
      p_nouveau_nom: nom,
    })
    setActionEditionEnCours(false)
    if (error) {
      setErreurEditionProduit(error.message || 'Erreur lors du renommage.')
      return
    }
    setProduits((liste) =>
      liste.map((p) => (p.id === produit.id ? { ...p, nom } : p))
    )
    afficherMessage(produit.id, 'Nom enregistré ✓')
  }

  async function enregistrerReference(produit) {
    const reference = referenceEdite.trim()
    if (reference === (produit.reference || '')) return
    setActionEditionEnCours(true)
    setErreurEditionProduit(null)
    const { error } = await supabase.rpc('definir_reference_produit', {
      p_benevole_id: benevole.id,
      p_produit_id: produit.id,
      p_reference: reference,
    })
    setActionEditionEnCours(false)
    if (error) {
      setErreurEditionProduit(error.message || "Erreur lors de l'enregistrement de la référence.")
      return
    }
    setProduits((liste) =>
      liste.map((p) => (p.id === produit.id ? { ...p, reference: reference || null } : p))
    )
    afficherMessage(produit.id, 'Référence enregistrée ✓')
  }

  async function enregistrerDelais(produit) {
    const texteLivraison = delaiLivraisonEdite.trim()
    const delaiLivraison = texteLivraison === '' ? null : Math.max(0, parseInt(texteLivraison, 10) || 0)
    setActionEditionEnCours(true)
    setErreurEditionProduit(null)
    const { error } = await supabase.rpc('definir_delais_produit', {
      p_benevole_id: benevole.id,
      p_produit_id: produit.id,
      p_delai_livraison_jours: delaiLivraison,
    })
    setActionEditionEnCours(false)
    if (error) {
      setErreurEditionProduit(error.message || "Erreur lors de l'enregistrement du délai.")
      return
    }
    setProduits((liste) =>
      liste.map((p) =>
        p.id === produit.id ? { ...p, delai_livraison_jours: delaiLivraison } : p
      )
    )
    afficherMessage(produit.id, 'Délai enregistré ✓')
  }

  async function mettreALaCorbeille(produit) {
    const { error } = await supabase.rpc('supprimer_produit', {
      p_benevole_id: benevole.id,
      p_produit_id: produit.id,
    })
    if (error) {
      afficherMessage(produit.id, 'Erreur')
      return
    }
    charger()
  }

  async function restaurerProduit(produit) {
    const { error } = await supabase.rpc('restaurer_produit', {
      p_benevole_id: benevole.id,
      p_produit_id: produit.id,
    })
    if (error) return
    charger()
  }

  async function archiverProduit(produit) {
    const { error } = await supabase.rpc('archiver_produit', {
      p_benevole_id: benevole.id,
      p_produit_id: produit.id,
    })
    if (error) {
      afficherMessage(produit.id, 'Erreur')
      return
    }
    charger()
  }

  async function desarchiverProduit(produit) {
    const { error } = await supabase.rpc('desarchiver_produit', {
      p_benevole_id: benevole.id,
      p_produit_id: produit.id,
    })
    if (error) return
    charger()
  }

  async function supprimerDefinitivement(produit) {
    if (
      !window.confirm(
        `Supprimer définitivement "${produit.nom}" ? Cette action est irréversible (son historique de ventes est conservé, mais la fiche produit disparaît).`
      )
    ) {
      return
    }
    const { error } = await supabase.rpc('supprimer_produit_definitivement', {
      p_benevole_id: benevole.id,
      p_produit_id: produit.id,
    })
    if (error) return
    charger()
  }

  // Tous les produits imprimables (qu'ils soient actuellement en vente ou
  // non, archivés ou non) — seule la corbeille (suppression) est exclue,
  // puisqu'un produit supprimé n'a plus vocation à figurer dans un état
  // des stocks.
  const produitsImprimables = useMemo(
    () =>
      produits
        .filter((p) => !p.supprime_le)
        .sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' })),
    [produits]
  )

  function ouvrirImpression() {
    setSelectionImpression(
      Object.fromEntries(produitsImprimables.map((p) => [p.id, true]))
    )
    setImpressionOuverte(true)
  }

  function fermerImpression() {
    if (impressionEnCours) return
    setImpressionOuverte(false)
  }

  function basculerSelectionImpression(id) {
    setSelectionImpression((etat) => ({ ...etat, [id]: !etat[id] }))
  }

  const touteSelectionImpression = produitsImprimables.every((p) => selectionImpression[p.id])

  function basculerTouteSelectionImpression() {
    const nouvelEtat = !touteSelectionImpression
    setSelectionImpression(
      Object.fromEntries(produitsImprimables.map((p) => [p.id, nouvelEtat]))
    )
  }

  async function genererImpressionStock() {
    const choisis = produitsImprimables.filter((p) => selectionImpression[p.id])
    if (choisis.length === 0) return
    setImpressionEnCours(true)
    try {
      const pdfBytes = await genererRapportStockPdf(choisis)
      const blob = new Blob([pdfBytes], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `stock_boutique_hcat_${new Date().toISOString().slice(0, 10)}.pdf`
      a.click()
      URL.revokeObjectURL(url)
      setImpressionOuverte(false)
    } catch (err) {
      console.error(err)
      window.alert("La génération du PDF a échoué. Réessaie.")
    } finally {
      setImpressionEnCours(false)
    }
  }

  // --- Import de photos en masse ---
  //
  // Enlève les accents et la ponctuation pour comparer des mots simples
  // (ex : "brodée" -> "brodee"), sans dépendre de la façon exacte dont le
  // nom a été tapé.
  function normaliserTexte(s) {
    return (s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  }

  const SUFFIXES_PRINCIPALE = ['face', 'f', 'devant', 'avant']
  const SUFFIXES_SUPPLEMENTAIRE = ['dos', 'd', 'arriere', 'back']

  // Devine, à partir du nom du fichier, s'il s'agit de la photo principale
  // ("... face.jpg", "... f.jpg") ou d'une photo supplémentaire
  // ("... dos.jpg", "... d.jpg"), et renvoie les mots restants (sans ce
  // suffixe) pour deviner le produit correspondant.
  function analyserNomFichier(nomFichier) {
    const sansExtension = nomFichier.replace(/\.[^.]+$/, '')
    const mots = normaliserTexte(sansExtension).split(' ').filter(Boolean)
    let type = 'principale'
    if (mots.length > 1) {
      const dernier = mots[mots.length - 1]
      if (SUFFIXES_SUPPLEMENTAIRE.includes(dernier)) {
        type = 'supplementaire'
        mots.pop()
      } else if (SUFFIXES_PRINCIPALE.includes(dernier)) {
        type = 'principale'
        mots.pop()
      }
    }
    return { mots, type }
  }

  // Propose le produit dont le nom partage le plus de mots avec le fichier
  // (comparaison approximative) — à vérifier/corriger par le bénévole avant
  // l'import, ce n'est qu'une suggestion de départ.
  function meilleurProduitPour(mots, produitsCandidats) {
    const ensembleFichier = new Set(mots)
    if (ensembleFichier.size === 0) return null
    let meilleur = null
    let meilleurScore = 0
    for (const p of produitsCandidats) {
      const motsProduit = new Set(normaliserTexte(p.nom).split(' ').filter(Boolean))
      if (motsProduit.size === 0) continue
      let intersection = 0
      for (const m of ensembleFichier) {
        if (motsProduit.has(m)) intersection += 1
      }
      const union = new Set([...ensembleFichier, ...motsProduit]).size
      const score = union === 0 ? 0 : intersection / union
      if (score > meilleurScore) {
        meilleurScore = score
        meilleur = p
      }
    }
    return meilleurScore >= 0.25 ? meilleur : null
  }

  function ouvrirImport() {
    setImportResultats(null)
    setImportLignes([])
    setImportOuvert(true)
  }

  function fermerImport() {
    if (importEnCours) return
    importLignes.forEach((l) => URL.revokeObjectURL(l.apercu))
    setImportOuvert(false)
    setImportLignes([])
    setImportResultats(null)
  }

  function onChoixFichiersImport(e) {
    const fichiers = Array.from(e.target.files || [])
    e.target.value = ''
    if (fichiers.length === 0) return
    const nouvellesLignes = fichiers.map((fichier, index) => {
      const { mots, type } = analyserNomFichier(fichier.name)
      const suggestion = meilleurProduitPour(mots, produitsImprimables)
      return {
        id: `${Date.now()}-${index}-${fichier.name}`,
        fichier,
        apercu: URL.createObjectURL(fichier),
        nomFichier: fichier.name,
        produitId: suggestion ? suggestion.id : '',
        type,
      }
    })
    setImportLignes((lignes) => [...lignes, ...nouvellesLignes])
  }

  function changerProduitImport(id, produitId) {
    setImportLignes((lignes) => lignes.map((l) => (l.id === id ? { ...l, produitId } : l)))
  }

  function changerTypeImport(id, type) {
    setImportLignes((lignes) => lignes.map((l) => (l.id === id ? { ...l, type } : l)))
  }

  function retirerLigneImport(id) {
    setImportLignes((lignes) => {
      const ligne = lignes.find((l) => l.id === id)
      if (ligne) URL.revokeObjectURL(ligne.apercu)
      return lignes.filter((l) => l.id !== id)
    })
  }

  const importPretes = importLignes.filter((l) => l.produitId)

  const TAILLE_MAX_IMPORT = 1400

  // Convertit le fichier choisi (quel que soit son format) en JPEG prêt à
  // envoyer : redimensionné si besoin, et surtout démarré sur un fond
  // BLANC avant d'y dessiner la photo — comme dans RecadrageModal — pour
  // qu'une éventuelle zone transparente ne devienne jamais noire à
  // l'export (un JPEG ne gère pas la transparence).
  function fichierVersBlobJpeg(fichier) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(fichier)
      const img = new Image()
      img.onload = () => {
        const ratio = Math.min(1, TAILLE_MAX_IMPORT / Math.max(img.naturalWidth, img.naturalHeight))
        const largeur = Math.max(1, Math.round(img.naturalWidth * ratio))
        const hauteur = Math.max(1, Math.round(img.naturalHeight * ratio))
        const canvas = document.createElement('canvas')
        canvas.width = largeur
        canvas.height = hauteur
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, largeur, hauteur)
        ctx.drawImage(img, 0, 0, largeur, hauteur)
        URL.revokeObjectURL(url)
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('Conversion échouée'))),
          'image/jpeg',
          0.88
        )
      }
      img.onerror = () => {
        URL.revokeObjectURL(url)
        reject(new Error('Image illisible'))
      }
      img.src = url
    })
  }

  async function televerserPhotoImport(produit, blob, type) {
    const chemin =
      type === 'supplementaire'
        ? `${produit.id}-extra-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`
        : `${produit.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`
    const { error: erreurUpload } = await supabase.storage
      .from(BUCKET_PHOTOS)
      .upload(chemin, blob, { upsert: true, contentType: 'image/jpeg' })
    if (erreurUpload) throw new Error("Échec de l'envoi")

    const { data: urlPublique } = supabase.storage.from(BUCKET_PHOTOS).getPublicUrl(chemin)

    if (type === 'supplementaire') {
      const { error } = await supabase.rpc('ajouter_photo_produit', {
        p_benevole_id: benevole.id,
        p_produit_id: produit.id,
        p_url: urlPublique.publicUrl,
      })
      if (error) throw new Error("Échec de l'ajout de la photo")
    } else {
      const { error } = await supabase.rpc('modifier_produit', {
        p_benevole_id: benevole.id,
        p_produit_id: produit.id,
        p_prix: produit.prix,
        p_actif: produit.actif,
        p_photo_url: urlPublique.publicUrl,
      })
      if (error) throw new Error("Échec de l'enregistrement")
    }
  }

  async function lancerImport() {
    const lignes = importLignes.filter((l) => l.produitId)
    if (lignes.length === 0) return
    const ignorees = importLignes.length - lignes.length
    setImportEnCours(true)
    setImportProgression({ fait: 0, total: lignes.length })
    const echouees = []
    let reussies = 0

    for (const ligne of lignes) {
      const produitCible = produits.find((p) => p.id === ligne.produitId)
      if (!produitCible) {
        echouees.push({ nomFichier: ligne.nomFichier, raison: 'Produit introuvable' })
        setImportProgression((p) => ({ ...p, fait: p.fait + 1 }))
        continue
      }
      try {
        const blob = await fichierVersBlobJpeg(ligne.fichier)
        await televerserPhotoImport(produitCible, blob, ligne.type)
        reussies += 1
      } catch (err) {
        echouees.push({ nomFichier: ligne.nomFichier, raison: err.message || 'Échec' })
      }
      setImportProgression((p) => ({ ...p, fait: p.fait + 1 }))
    }

    importLignes.forEach((l) => URL.revokeObjectURL(l.apercu))
    setImportLignes([])
    setImportEnCours(false)
    setImportResultats({ reussies, ignorees, echouees })
    charger()
  }

  if (chargement) return <div className="chargement">Chargement…</div>
  if (erreur) return <p className="erreur">{erreur}</p>

  return (
    <>
      <div className="bloc">
        <h2>Nouveau produit</h2>
        <form className="formulaire-inline" onSubmit={creerProduit}>
          <div className="champ">
            <label>Nom</label>
            <input
              type="text"
              value={nouveauNom}
              onChange={(e) => setNouveauNom(e.target.value)}
              placeholder="Ex : Débardeur running"
            />
          </div>
          <div className="champ">
            <label>Prix (€)</label>
            <input
              type="number"
              step="0.5"
              min="0"
              value={nouveauPrix}
              onChange={(e) => setNouveauPrix(e.target.value)}
              placeholder="0.00"
            />
          </div>
          <div className="champ">
            <label>Type</label>
            <select value={nouveauType} onChange={(e) => setNouveauType(e.target.value)}>
              <option value="sans_taille">Sans taille (goodie)</option>
              <option value="adulte">Vêtement adulte (S à XXL)</option>
              <option value="enfant">Vêtement enfant (par âge)</option>
            </select>
          </div>
          <button className="bouton-principal" type="submit" disabled={creationEnCours}>
            {creationEnCours ? 'Création…' : '+ Ajouter ce produit'}
          </button>
        </form>
        {erreurCreation && <p className="erreur">{erreurCreation}</p>}
      </div>

      <div className="bloc">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <h2 style={{ margin: 0 }}>Gestion des produits</h2>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="bouton-secondaire" onClick={ouvrirImport}>
              📸 Importer des photos en masse
            </button>
            <button type="button" className="bouton-secondaire" onClick={ouvrirImpression}>
              🖨️ Imprimer le stock
            </button>
          </div>
        </div>
        <p style={{ color: 'var(--texte-clair)' }}>
          Les prix, le stock et les photos se mettent à jour immédiatement pour
          tous les bénévoles. Triés comme sur l'écran Vente (par catégorie,
          puis par ordre d'affichage) — utilise les flèches ▲▼ pour changer
          la position d'un article au sein de sa catégorie.
        </p>
        <p style={{ color: 'var(--texte-clair)' }}>
          Décoche <strong>En vente</strong> sur un article pour qu'il
          n'apparaisse plus dans l'écran de vente — même s'il reste en
          stock — sans avoir à l'archiver ni le supprimer. Coche-la à
          nouveau pour le remettre en vente instantanément.
        </p>

        <aside className="filtres-categories" style={{ marginBottom: 16 }}>
          <h2>Filtrer</h2>
          <button
            type="button"
            className="bouton-tout-filtres"
            onClick={basculerToutesCategories}
          >
            {toutesCategoriesActives ? 'Tout désélectionner' : 'Tout sélectionner'}
          </button>
          {CATEGORIES.map((cat) => (
            <label className="filtre-case" key={cat.cle}>
              <input
                type="checkbox"
                checked={categoriesActives[cat.cle]}
                onChange={() => basculerCategorie(cat.cle)}
              />
              {cat.label}
              <span className="compte">{comptesParCategorie[cat.cle]}</span>
            </label>
          ))}
        </aside>

        <div style={{ overflowX: 'auto' }}>
        <table className="tableau-admin">
          <thead>
            <tr>
              <th>Photo</th>
              <th>Produit</th>
              <th>Prix (€)</th>
              <th title="Coché = visible dans l'écran de vente. Décoché = masqué, même si du stock reste disponible.">
                En vente
              </th>
              <th title="Stock actuel de chaque taille, et à côté son seuil de réapprovisionnement (vide = pas d'alerte pour cette taille). Le délai de livraison, lui, se règle une fois pour tout l'article, dans le panneau « ✏️ Modifier ».">
                Stock / Seuil
              </th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {produitsActifs.map((produit, index) => {
              const categorie = categorieProduit(produit)
              const fondLigne =
                categorie === 'enfant'
                  ? 'var(--fond-ligne-enfant)'
                  : categorie === 'adulte'
                    ? 'var(--fond-ligne-adulte)'
                    : undefined
              // Premier/dernier DE SA CATÉGORIE dans la liste actuellement
              // affichée (pas forcément du catalogue entier si un filtre de
              // catégorie est actif) — détermine quelles flèches désactiver.
              const estPremierDeCategorie =
                index === 0 || categorieProduit(produitsActifs[index - 1]) !== categorie
              const estDernierDeCategorie =
                index === produitsActifs.length - 1 ||
                categorieProduit(produitsActifs[index + 1]) !== categorie
              return (
              <Fragment key={produit.id}>
              <tr style={fondLigne ? { background: fondLigne } : undefined}>
                <td>
                  <div className="produit-image" style={{ width: 56, height: 56 }}>
                    {produit.photo_url ? (
                      <img src={produit.photo_url} alt={produit.nom} />
                    ) : (
                      '🛍️'
                    )}
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={!!enTransfert[produit.id]}
                    onChange={(e) => {
                      const fichier = e.target.files?.[0]
                      if (fichier) setRecadrage({ produit, fichier, cible: 'principale' })
                      e.target.value = ''
                    }}
                  />

                  <div className="photos-supp">
                    {(produit.produit_photos || [])
                      .slice()
                      .sort((a, b) => a.ordre - b.ordre)
                      .map((photo) => (
                        <div className="photo-supp-vignette" key={photo.id}>
                          <img src={photo.url} alt="" />
                          <button
                            type="button"
                            title="Retirer cette photo"
                            onClick={() => supprimerPhotoSupplementaire(photo)}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    <label className="photo-supp-ajout" title="Ajouter une photo (ex : dos)">
                      +
                      <input
                        type="file"
                        accept="image/*"
                        disabled={!!enTransfert[produit.id]}
                        onChange={(e) => {
                          const fichier = e.target.files?.[0]
                          if (fichier) setRecadrage({ produit, fichier, cible: 'supplementaire' })
                          e.target.value = ''
                        }}
                      />
                    </label>
                  </div>
                </td>
                <td>
                  {produit.nom}
                  <div className="reference-produit">
                    Réf. : {produit.reference || '—'}
                  </div>
                  {!produit.prix && (
                    <div>
                      <span className="pastille a-definir">Prix à définir</span>
                    </div>
                  )}
                  {(() => {
                    const stock = stockTotalProduit(produit)
                    return stock !== null && stock <= 0 ? (
                      <div>
                        <span className="pastille masque">
                          Masqué en vente (stock à 0)
                        </span>
                      </div>
                    ) : null
                  })()}
                </td>
                <td>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    defaultValue={produit.prix}
                    onBlur={(e) => {
                      const valeur = parseFloat(e.target.value) || 0
                      if (valeur !== produit.prix) {
                        sauvegarderProduit(produit, { prix: valeur })
                      }
                    }}
                  />
                </td>
                <td>
                  <input
                    type="checkbox"
                    className="case-en-vente"
                    title={
                      produit.actif
                        ? 'Visible en vente — décocher pour le masquer'
                        : 'Masqué en vente — cocher pour le rendre visible'
                    }
                    checked={produit.actif}
                    onChange={(e) =>
                      sauvegarderProduit(produit, { actif: e.target.checked })
                    }
                  />
                </td>
                <td>
                  {(produit.variantes_produit || []).length > 0 && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'auto 56px 64px',
                        columnGap: 6,
                        rowGap: 4,
                        alignItems: 'center',
                        marginBottom: 6,
                      }}
                    >
                      <span />
                      <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--texte-clair)' }}>
                        Stock
                      </span>
                      <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--texte-clair)' }}>
                        Seuil
                      </span>
                      {(produit.variantes_produit || [])
                        .slice()
                        .sort((a, b) => comparerTailles(a.taille, b.taille))
                        .map((variante) => (
                          <Fragment key={variante.id}>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              {variante.taille && (
                                <>
                                  <span>{variante.taille}</span>
                                  <button
                                    type="button"
                                    className="bouton-icone"
                                    title="Corriger le libellé de cette taille"
                                    onClick={() => ouvrirModificationTaille(produit, variante)}
                                  >
                                    ✏️
                                  </button>
                                  <button
                                    type="button"
                                    className="bouton-icone"
                                    title="Supprimer cette taille"
                                    disabled={!!suppressionTailleEnCours[variante.id]}
                                    onClick={() => supprimerTailleVariante(produit, variante)}
                                  >
                                    ×
                                  </button>
                                </>
                              )}
                            </span>
                            <input
                              type="number"
                              min="0"
                              defaultValue={variante.stock_qty}
                              title="Stock actuel"
                              style={{ width: 56 }}
                              onBlur={(e) => {
                                if (parseInt(e.target.value, 10) !== variante.stock_qty) {
                                  sauvegarderStock(variante, produit.id, e.target.value)
                                }
                              }}
                            />
                            <input
                              type="number"
                              min="0"
                              defaultValue={variante.seuil_reappro ?? ''}
                              placeholder="seuil"
                              title="Seuil de réapprovisionnement pour cette taille — vide = pas d'alerte"
                              style={{ width: 64 }}
                              onBlur={(e) => {
                                const texte = e.target.value.trim()
                                const valeurActuelle =
                                  variante.seuil_reappro != null ? String(variante.seuil_reappro) : ''
                                if (texte !== valeurActuelle) {
                                  sauvegarderSeuilReappro(variante, produit.id, e.target.value)
                                }
                              }}
                            />
                          </Fragment>
                        ))}
                    </div>
                  )}
                  {produit.necessite_taille && (
                    <button
                      type="button"
                      className="bouton-secondaire"
                      style={{ padding: '4px 10px', fontSize: '0.85rem' }}
                      onClick={() => ouvrirAjoutTaille(produit)}
                    >
                      + Ajouter une taille
                    </button>
                  )}
                  {produit.jeu_tailles === 'enfant' && (
                    <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                      <button
                        type="button"
                        className="bouton-secondaire"
                        style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                        disabled={!!applicationTailleEnCours[produit.id]}
                        onClick={() => appliquerTaillesStandard(produit, 'age_precis')}
                        title="Ajoute les tailles manquantes parmi : 6 ans, 8 ans, 10 ans, 12 ans"
                      >
                        Âge précis
                      </button>
                      <button
                        type="button"
                        className="bouton-secondaire"
                        style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                        disabled={!!applicationTailleEnCours[produit.id]}
                        onClick={() => appliquerTaillesStandard(produit, 'plage_age')}
                        title="Ajoute les tailles manquantes parmi : 3-4, 5-6, 7-8, 9-11, 12-13 ans"
                      >
                        Tranche d'âge
                      </button>
                    </div>
                  )}
                </td>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <button
                        type="button"
                        className="bouton-icone"
                        title="Monter dans la liste (au sein de sa catégorie)"
                        disabled={estPremierDeCategorie || !!deplacementEnCours[produit.id]}
                        onClick={() => deplacerProduit(produit, 'monter')}
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        className="bouton-icone"
                        title="Descendre dans la liste (au sein de sa catégorie)"
                        disabled={estDernierDeCategorie || !!deplacementEnCours[produit.id]}
                        onClick={() => deplacerProduit(produit, 'descendre')}
                      >
                        ▼
                      </button>
                    </div>
                    <button
                      className="bouton-icone"
                      title="Modifier le nom / la référence"
                      onClick={() => ouvrirEdition(produit)}
                    >
                      ✏️
                    </button>
                    <button
                      className="bouton-icone"
                      title="Archiver (on ne le commande plus pour l'instant, mais on garde sa fiche)"
                      onClick={() => archiverProduit(produit)}
                    >
                      📦
                    </button>
                    <button
                      className="bouton-icone"
                      title="Mettre à la corbeille"
                      onClick={() => mettreALaCorbeille(produit)}
                    >
                      🗑️
                    </button>
                    {messages[produit.id]}
                  </div>
                </td>
              </tr>
              {ligneOuverte === produit.id && (
                <tr>
                  <td colSpan={6}>
                    <div className="panneau-edition">
                      <div className="champ">
                        <label>Nom (affiché sur l'écran de vente)</label>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <input
                            type="text"
                            value={nomEdite}
                            onChange={(e) => setNomEdite(e.target.value)}
                          />
                          <button
                            className="bouton-secondaire"
                            disabled={
                              actionEditionEnCours ||
                              !nomEdite.trim() ||
                              nomEdite.trim() === produit.nom
                            }
                            onClick={() => renommerProduit(produit)}
                          >
                            Enregistrer le nom
                          </button>
                        </div>
                      </div>

                      <div className="champ">
                        <label>
                          Référence (code interne pour le stock, ex : code
                          fournisseur — non visible en vente)
                        </label>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <input
                            type="text"
                            value={referenceEdite}
                            placeholder="Ex : HCT-PULL-001"
                            onChange={(e) => setReferenceEdite(e.target.value)}
                          />
                          <button
                            className="bouton-secondaire"
                            disabled={
                              actionEditionEnCours ||
                              referenceEdite.trim() === (produit.reference || '')
                            }
                            onClick={() => enregistrerReference(produit)}
                          >
                            Enregistrer la référence
                          </button>
                        </div>
                      </div>

                      <div className="champ">
                        <label>
                          Délai de livraison (en jours), affiché sur la page
                          Réapprovisionnement quand une taille manque de
                          stock
                        </label>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                          <div>
                            <label style={{ fontSize: '0.78rem' }}>Délai de livraison</label>
                            <input
                              type="number"
                              min="0"
                              style={{ width: 90 }}
                              value={delaiLivraisonEdite}
                              onChange={(e) => setDelaiLivraisonEdite(e.target.value)}
                              placeholder="jours"
                            />
                          </div>
                          <button
                            className="bouton-secondaire"
                            disabled={
                              actionEditionEnCours ||
                              delaiLivraisonEdite.trim() === (produit.delai_livraison_jours != null ? String(produit.delai_livraison_jours) : '')
                            }
                            onClick={() => enregistrerDelais(produit)}
                          >
                            Enregistrer le délai
                          </button>
                        </div>
                      </div>

                      <p style={{ color: 'var(--texte-clair)', fontSize: '0.85rem' }}>
                        Le seuil de réapprovisionnement se règle désormais
                        taille par taille, dans le champ « seuil » à côté du
                        stock de chaque taille (colonne «&nbsp;Stock /
                        Seuil&nbsp;»).
                      </p>

                      {erreurEditionProduit && <p className="erreur">{erreurEditionProduit}</p>}

                      <button className="bouton-secondaire" onClick={fermerEdition}>
                        Fermer
                      </button>
                    </div>
                  </td>
                </tr>
              )}
              </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      </div>

      <div className="bloc">
        <button
          className="bouton-secondaire"
          onClick={() => setArchiveOuverte((v) => !v)}
        >
          📦 Archivés ({produitsArchives.length}){' '}
          {archiveOuverte ? '▲' : '▼'}
        </button>
        {archiveOuverte && (
          <div style={{ overflowX: 'auto', marginTop: 12 }}>
            {produitsArchives.length === 0 ? (
              <p style={{ color: 'var(--texte-clair)' }}>Aucun produit archivé.</p>
            ) : (
              <table className="tableau-admin">
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th>Prix (€)</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {produitsArchives.map((produit) => (
                    <tr key={produit.id}>
                      <td>{produit.nom}</td>
                      <td>{formatEuros(produit.prix)}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            className="bouton-secondaire"
                            onClick={() => desarchiverProduit(produit)}
                          >
                            ♻️ Désarchiver
                          </button>
                          <button
                            className="bouton-icone"
                            title="Mettre à la corbeille"
                            onClick={() => mettreALaCorbeille(produit)}
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      <div className="bloc">
        <button
          className="bouton-secondaire"
          onClick={() => setCorbeilleOuverte((v) => !v)}
        >
          🗑️ Corbeille ({produitsCorbeille.length}){' '}
          {corbeilleOuverte ? '▲' : '▼'}
        </button>
        {corbeilleOuverte && (
          <div style={{ overflowX: 'auto', marginTop: 12 }}>
            {produitsCorbeille.length === 0 ? (
              <p style={{ color: 'var(--texte-clair)' }}>La corbeille est vide.</p>
            ) : (
              <table className="tableau-admin">
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th>Prix (€)</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {produitsCorbeille.map((produit) => (
                    <tr key={produit.id}>
                      <td>{produit.nom}</td>
                      <td>{formatEuros(produit.prix)}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            className="bouton-secondaire"
                            onClick={() => restaurerProduit(produit)}
                          >
                            ♻️ Restaurer
                          </button>
                          <button
                            className="bouton-icone"
                            title="Supprimer définitivement"
                            onClick={() => supprimerDefinitivement(produit)}
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      <div className="bloc">
        <h2>Jeu du palet</h2>
        <p style={{ color: 'var(--texte-clair)' }}>
          Détermine comment se vend « Jeux du palet ». Le code de la fonction
          complète (numéro, nom, téléphone) reste en place quel que soit le
          choix — il suffit de le réactiver ici, aucune intervention n'est
          nécessaire pour changer d'avis.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 640 }}>
          {[
            {
              valeur: 'desactive',
              titre: 'Désactivée',
              description:
                "Achat simple (2€, quantité libre) dans la page Vente, comme n'importe quel goodie. L'onglet « Jeux du palet » est masqué.",
            },
            {
              valeur: 'page_seule',
              titre: 'Page dédiée uniquement',
              description:
                "L'onglet « Jeux du palet » revient (choix du numéro, nom, téléphone). Dans la page Vente, l'article reste un achat simple.",
            },
            {
              valeur: 'complet',
              titre: 'Complète',
              description:
                'Choix du numéro, nom et téléphone à la fois dans la page Vente (en une seule fenêtre, combinable avec le reste du panier) et dans l\'onglet dédié.',
            },
          ].map((option) => (
            <label
              key={option.valeur}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
                padding: '10px 14px',
                borderRadius: 10,
                border: '1px solid var(--bordure)',
                background: 'var(--fond)',
                cursor: modePaletEnCours ? 'default' : 'pointer',
              }}
            >
              <input
                type="radio"
                name="mode-jeu-palet"
                style={{ width: 18, height: 18, flexShrink: 0, marginTop: 2 }}
                checked={jeuPaletMode === option.valeur}
                disabled={modePaletEnCours}
                onChange={() => changerModeJeuPalet(option.valeur)}
              />
              <span>
                <b>{option.titre}</b>
                <br />
                <span style={{ color: 'var(--texte-clair)', fontSize: '0.85rem' }}>
                  {option.description}
                </span>
              </span>
            </label>
          ))}
        </div>
        {modePaletEnCours && (
          <p style={{ color: 'var(--texte-clair)', marginTop: 10 }}>Enregistrement…</p>
        )}
      </div>

      <div className="bloc">
        <h2>Gourde personnalisée</h2>
        <p style={{ color: 'var(--texte-clair)' }}>
          Détermine si « Custom Gourde » est proposé. Projet pas encore
          validé par le staff : laisse sur « Désactivée » tant que ce n'est
          pas tranché — rien n'est perdu, il suffit de réactiver ici le jour
          venu.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 640 }}>
          {[
            {
              valeur: false,
              titre: 'Désactivée',
              description:
                "L'onglet « Gourde » est masqué, et « Custom Gourde » disparaît entièrement de la grille d'articles de la page Vente.",
            },
            {
              valeur: true,
              titre: 'Activée',
              description:
                "L'onglet « Gourde » revient, et « Custom Gourde » redevient achetable en page Vente avec son formulaire de personnalisation (prénom, numéro, pose, stickers).",
            },
          ].map((option) => (
            <label
              key={String(option.valeur)}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
                padding: '10px 14px',
                borderRadius: 10,
                border: '1px solid var(--bordure)',
                background: 'var(--fond)',
                cursor: gourdeActifEnCours ? 'default' : 'pointer',
              }}
            >
              <input
                type="radio"
                name="gourde-active"
                style={{ width: 18, height: 18, flexShrink: 0, marginTop: 2 }}
                checked={gourdeActif === option.valeur}
                disabled={gourdeActifEnCours}
                onChange={() => changerGourdeActif(option.valeur)}
              />
              <span>
                <b>{option.titre}</b>
                <br />
                <span style={{ color: 'var(--texte-clair)', fontSize: '0.85rem' }}>
                  {option.description}
                </span>
              </span>
            </label>
          ))}
        </div>
        {gourdeActifEnCours && (
          <p style={{ color: 'var(--texte-clair)', marginTop: 10 }}>Enregistrement…</p>
        )}
      </div>

      {recadrage && (
        <RecadrageModal
          fichier={recadrage.fichier}
          onValider={confirmerRecadrage}
          onAnnuler={annulerRecadrage}
        />
      )}

      {tailleAModifier && (
        <div className="fond-modale" onClick={fermerModificationTaille}>
          <div className="modale" onClick={(e) => e.stopPropagation()}>
            <h2>Corriger la taille</h2>
            <p>
              {tailleAModifier.produit.nom} — actuellement «{' '}
              {tailleAModifier.variante.taille} »
            </p>
            <p style={{ color: 'var(--texte-clair)' }}>
              À utiliser quand l'étiquette du vêtement ne correspond pas à la
              fiche (ex : marqué « 5-6 ans » alors que c'est un « 5 ans »).
              Les ventes déjà enregistrées sous l'ancien libellé seront elles
              aussi corrigées dans l'historique.
            </p>
            <div className="champ">
              <label>Nouvelle taille</label>
              {tailleAModifier.produit.jeu_tailles === 'enfant' ? (
                <select
                  autoFocus
                  value={nouvelleTailleTexte}
                  onChange={(e) => setNouvelleTailleTexte(e.target.value)}
                >
                  <option value="">— Choisir un âge —</option>
                  {agesLibres(
                    tailleAModifier.produit,
                    tailleAModifier.variante.taille
                  ).map((age) => (
                    <option key={age} value={age}>
                      {age}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  autoFocus
                  value={nouvelleTailleTexte}
                  onChange={(e) => setNouvelleTailleTexte(e.target.value)}
                />
              )}
            </div>
            {erreurTaille && <p className="erreur">{erreurTaille}</p>}
            <div className="modale-actions">
              <button
                className="bouton-secondaire"
                onClick={fermerModificationTaille}
                disabled={actionTailleEnCours}
              >
                Annuler
              </button>
              <button
                className="bouton-principal"
                onClick={confirmerModificationTaille}
                disabled={actionTailleEnCours || !nouvelleTailleTexte.trim()}
              >
                {actionTailleEnCours ? 'Enregistrement…' : 'Confirmer la correction'}
              </button>
            </div>
          </div>
        </div>
      )}

      {impressionOuverte && (
        <div className="fond-modale" onClick={fermerImpression}>
          <div className="modale" onClick={(e) => e.stopPropagation()}>
            <h2>Imprimer le stock</h2>
            <p style={{ color: 'var(--texte-clair)' }}>
              Choisis les articles à inclure (en vente ou non, archivés ou
              non). Un PDF listant leurs tailles et leur stock sera généré.
            </p>
            <button
              type="button"
              className="bouton-tout-filtres"
              style={{ marginBottom: 10 }}
              onClick={basculerTouteSelectionImpression}
            >
              {touteSelectionImpression ? 'Tout désélectionner' : 'Tout sélectionner'}
            </button>
            <div
              style={{
                maxHeight: '45vh',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                border: '1px solid var(--bordure)',
                borderRadius: 10,
                padding: 10,
              }}
            >
              {produitsImprimables.map((p) => (
                <label
                  key={p.id}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}
                >
                  <input
                    type="checkbox"
                    checked={!!selectionImpression[p.id]}
                    onChange={() => basculerSelectionImpression(p.id)}
                  />
                  {p.nom}
                  {p.archive_le && (
                    <span className="pastille masque" style={{ fontSize: '0.68rem' }}>
                      archivé
                    </span>
                  )}
                  {!p.actif && !p.archive_le && (
                    <span className="pastille masque" style={{ fontSize: '0.68rem' }}>
                      hors vente
                    </span>
                  )}
                </label>
              ))}
            </div>
            <div className="modale-actions">
              <button className="bouton-secondaire" onClick={fermerImpression} disabled={impressionEnCours}>
                Annuler
              </button>
              <button
                className="bouton-principal"
                onClick={genererImpressionStock}
                disabled={
                  impressionEnCours ||
                  produitsImprimables.every((p) => !selectionImpression[p.id])
                }
              >
                {impressionEnCours ? 'Génération…' : '🖨️ Générer le PDF'}
              </button>
            </div>
          </div>
        </div>
      )}

      {importOuvert && (
        <div className="fond-modale" onClick={fermerImport}>
          <div className="modale modale-large" onClick={(e) => e.stopPropagation()}>
            <h2>Importer des photos en masse</h2>
            <p style={{ color: 'var(--texte-clair)' }}>
              Sélectionne plusieurs photos d'un coup : chacune est associée
              automatiquement au produit dont le nom se rapproche le plus —
              vérifie et corrige la liste ci-dessous avant d'importer. Un nom
              de fichier finissant par « face » ou « f » remplace la photo
              principale ; un nom finissant par « dos » ou « d » ajoute une
              photo supplémentaire.
            </p>

            {!importResultats && (
              <>
                <label
                  className="bouton-secondaire"
                  style={{ display: 'inline-block', cursor: 'pointer' }}
                >
                  + Choisir des photos
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={importEnCours}
                    onChange={onChoixFichiersImport}
                    style={{ display: 'none' }}
                  />
                </label>

                {importLignes.length > 0 && (
                  <>
                    <p style={{ marginTop: 12, marginBottom: 8, fontSize: '0.85rem', color: 'var(--texte-clair)' }}>
                      {importLignes.length} photo(s) sélectionnée(s) — {importPretes.length} associée(s) à un produit.
                    </p>
                    <div
                      style={{
                        maxHeight: '45vh',
                        overflowY: 'auto',
                        border: '1px solid var(--bordure)',
                        borderRadius: 10,
                        padding: 8,
                      }}
                    >
                      {importLignes.map((ligne) => (
                        <div
                          key={ligne.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: '6px 0',
                            borderBottom: '1px solid var(--bordure)',
                          }}
                        >
                          <img
                            src={ligne.apercu}
                            alt=""
                            style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: '0.75rem',
                                color: 'var(--texte-clair)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={ligne.nomFichier}
                            >
                              {ligne.nomFichier}
                            </div>
                            <select
                              value={ligne.produitId}
                              disabled={importEnCours}
                              onChange={(e) => changerProduitImport(ligne.id, e.target.value)}
                              style={{ width: '100%', marginTop: 2 }}
                            >
                              <option value="">— Choisir un produit —</option>
                              {produitsImprimables.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.nom}
                                </option>
                              ))}
                            </select>
                          </div>
                          <select
                            value={ligne.type}
                            disabled={importEnCours}
                            onChange={(e) => changerTypeImport(ligne.id, e.target.value)}
                            style={{ width: 108, flexShrink: 0 }}
                          >
                            <option value="principale">Principale</option>
                            <option value="supplementaire">Suppl.</option>
                          </select>
                          <button
                            type="button"
                            className="bouton-icone"
                            title="Retirer cette photo de l'import"
                            disabled={importEnCours}
                            onClick={() => retirerLigneImport(ligne.id)}
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {importEnCours && (
                  <p style={{ marginTop: 10, fontWeight: 700, color: 'var(--bleu)' }}>
                    Import en cours… {importProgression.fait} / {importProgression.total}
                  </p>
                )}
              </>
            )}

            {importResultats && (
              <div>
                <p style={{ fontWeight: 700, color: 'var(--vert)' }}>
                  ✅ {importResultats.reussies} photo(s) importée(s) avec succès.
                </p>
                {importResultats.ignorees > 0 && (
                  <p style={{ color: 'var(--texte-clair)' }}>
                    {importResultats.ignorees} photo(s) ignorée(s) (aucun produit choisi).
                  </p>
                )}
                {importResultats.echouees.length > 0 && (
                  <>
                    <p className="erreur">{importResultats.echouees.length} échec(s) :</p>
                    <ul style={{ fontSize: '0.85rem', color: 'var(--rouge)' }}>
                      {importResultats.echouees.map((e, i) => (
                        <li key={i}>
                          {e.nomFichier} — {e.raison}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}

            <div className="modale-actions">
              <button className="bouton-secondaire" onClick={fermerImport} disabled={importEnCours}>
                {importResultats ? 'Fermer' : 'Annuler'}
              </button>
              {!importResultats && (
                <button
                  className="bouton-principal"
                  onClick={lancerImport}
                  disabled={importEnCours || importPretes.length === 0}
                >
                  {importEnCours ? 'Import en cours…' : `Importer ${importPretes.length} photo(s)`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {produitAjoutTaille && (
        <div className="fond-modale" onClick={fermerAjoutTaille}>
          <div className="modale" onClick={(e) => e.stopPropagation()}>
            <h2>Ajouter une taille</h2>
            <p>{produitAjoutTaille.nom}</p>
            <p style={{ color: 'var(--texte-clair)' }}>
              Utile par exemple pour passer d'un système par tranche d'âge à
              des âges précis : ajoute ici les tailles qui manquent, en plus
              de celles déjà présentes. Le stock démarre à 0.
            </p>
            <div className="champ">
              <label>Taille</label>
              {produitAjoutTaille.jeu_tailles === 'enfant' ? (
                <select
                  autoFocus
                  value={nouvelleTailleAjout}
                  onChange={(e) => setNouvelleTailleAjout(e.target.value)}
                >
                  <option value="">— Choisir un âge —</option>
                  {agesLibres(produitAjoutTaille, null).map((age) => (
                    <option key={age} value={age}>
                      {age}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  autoFocus
                  placeholder="Ex : 3XL"
                  value={nouvelleTailleAjout}
                  onChange={(e) => setNouvelleTailleAjout(e.target.value)}
                />
              )}
            </div>
            {erreurAjoutTaille && <p className="erreur">{erreurAjoutTaille}</p>}
            <div className="modale-actions">
              <button
                className="bouton-secondaire"
                onClick={fermerAjoutTaille}
                disabled={actionAjoutTailleEnCours}
              >
                Annuler
              </button>
              <button
                className="bouton-principal"
                onClick={confirmerAjoutTaille}
                disabled={actionAjoutTailleEnCours || !nouvelleTailleAjout.trim()}
              >
                {actionAjoutTailleEnCours ? 'Ajout…' : 'Ajouter cette taille'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
