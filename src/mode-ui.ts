// Modes (Florian, 13.12.2026) : débutant = une action à la fois, réglages avancés masqués (classe « avance ») ;
// confirmé = moins de texte (classe « explication » masquée), menus « Personnaliser » ouverts.
export const enConfirme = (): boolean => globalThis.document?.body?.dataset.mode === "confirme";

/** Attribut « open » d'un menu Personnaliser : ouvert en confirmé, ou si le membre a déjà changé un réglage. */
export const ouvertEnConfirme = (dejaChange = false): string => (enConfirme() || dejaChange ? " open" : "");
