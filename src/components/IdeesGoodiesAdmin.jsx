import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'

// Boîte à idées : les suggestions de goodies déposées par les clients sur
// l'onglet « Idées » de la page publique. Consultation et suivi (coché
// traité / pas traité) réservés aux responsables.
export default function IdeesGoodiesAdmin({ benevoleId }) {
  const [idees, setIdees] = useState([])
  const [chargement, setChargement] = useState(true)
  const [erreur, setErreur] = useState(null)
  const [actionEnCours, setActionEnCours] = useState({})
  const [afficherTraitees, setAfficherTraitees] = useState(false)

  const charger = useCallback(async () => {
    setErreur(null)
    const { data, error } = await supabase.rpc('lister_idees_goodies', {
      p_benevole_id: benevoleId,
    })
    if (error) {
      setErreur('Impossible de charger les idées proposées.')
    } else {
      setIdees(data || [])
    }
    setChargement(false)
  }, [benevoleId])

  useEffect(() => {
    charger()
  }, [charger])

  async function toggleTraite(idee) {
    setActionEnCours((e) => ({ ...e, [idee.id]: true }))
    const { error } = await supabase.rpc('marquer_idee_goodie_traitee', {
      p_benevole_id: benevoleId,
      p_id: idee.id,
      p_traite: !idee.traite,
    })
    setActionEnCours((e) => ({ ...e, [idee.id]: false }))
    if (!error) charger()
  }

  async function supprimer(idee) {
    setActionEnCours((e) => ({ ...e, [idee.id]: true }))
    const { error } = await supabase.rpc('supprimer_idee_goodie', {
      p_benevole_id: benevoleId,
      p_id: idee.id,
    })
    setActionEnCours((e) => ({ ...e, [idee.id]: false }))
    if (!error) charger()
  }

  const enAttente = idees.filter((i) => !i.traite)
  const traitees = idees.filter((i) => i.traite)
  const affichees = afficherTraitees ? idees : enAttente

  return (
    <div className="bloc" style={{ marginTop: 32 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0 }}>
          Idées de goodies (clients)
          {enAttente.length > 0 && (
            <span
              style={{
                marginLeft: 10,
                background: 'var(--rouge)',
                color: 'white',
                borderRadius: 999,
                padding: '2px 9px',
                fontSize: '0.8rem',
                fontWeight: 700,
              }}
            >
              {enAttente.length}
            </span>
          )}
        </h2>
        {traitees.length > 0 && (
          <button
            type="button"
            className="bouton-secondaire"
            style={{ flex: 'none' }}
            onClick={() => setAfficherTraitees((v) => !v)}
          >
            {afficherTraitees ? 'Masquer les traitées' : `Voir aussi les traitées (${traitees.length})`}
          </button>
        )}
      </div>
      <p style={{ color: 'var(--texte-clair)', fontSize: '0.85rem' }}>
        Idées déposées par les clients sur l'onglet « Idées » de la page de commande.
      </p>

      {chargement && <p className="chargement">Chargement…</p>}
      {erreur && <p className="erreur">{erreur}</p>}

      {!chargement && !erreur && (
        <div className="lignes-pretes" style={{ maxHeight: 'none' }}>
          {affichees.map((idee) => (
            <div className={`ligne-prete${idee.traite ? '' : ''}`} key={idee.id} style={{ cursor: 'default', alignItems: 'flex-start' }}>
              <label className="ck" title={idee.traite ? 'Marquer comme pas traitée' : 'Marquer comme traitée'} style={{ marginTop: 2 }}>
                <input
                  type="checkbox"
                  checked={idee.traite}
                  disabled={!!actionEnCours[idee.id]}
                  onChange={() => toggleTraite(idee)}
                />
              </label>
              <span className="panier-ligne-info" style={{ opacity: idee.traite ? 0.6 : 1 }}>
                <span className="panier-ligne-nom" style={{ whiteSpace: 'normal' }}>
                  {idee.description}
                </span>
                <span className="panier-ligne-detail">
                  {new Date(idee.created_at).toLocaleDateString('fr-FR')}
                  {idee.nom_client ? ` · ${idee.nom_client}` : ''}
                  {idee.telephone_client ? ` · ${idee.telephone_client}` : ''}
                  {idee.lien && (
                    <>
                      {' · '}
                      <a href={idee.lien} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--bleu-clair)' }}>
                        Voir le lien
                      </a>
                    </>
                  )}
                </span>
              </span>
              <button
                type="button"
                className="bouton-icone"
                title="Supprimer cette idée"
                disabled={!!actionEnCours[idee.id]}
                onClick={() => supprimer(idee)}
              >
                ×
              </button>
            </div>
          ))}
          {affichees.length === 0 && (
            <p className="panier-vide">
              {afficherTraitees ? 'Aucune idée pour le moment' : 'Aucune idée en attente'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
