// « Agrandir » : ouvre un dessin (schéma, carte, implantation, trajets) en plein écran,
// avec boutons + et −, molette, glisser pour se déplacer et pincer à deux doigts.
// Sans bibliothèque : on change seulement le viewBox d'une copie du SVG.

const CONTENEURS = ".schema-svg, .carte-svg";

/** Ajoute un bouton « Agrandir » au-dessus de chaque dessin, y compris ceux dessinés plus tard. */
export function brancherAgrandir(racine: HTMLElement): void {
  const ajouter = (): void => {
    for (const c of racine.querySelectorAll<HTMLElement>(CONTENEURS)) {
      if (c.previousElementSibling?.classList.contains("agrandir")) continue;
      if (!c.querySelector("svg")) continue;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn discret agrandir";
      b.textContent = "Agrandir le dessin";
      c.before(b);
    }
  };
  ajouter();
  new MutationObserver(ajouter).observe(racine, { childList: true, subtree: true });
  racine.addEventListener("click", (e) => {
    const b = (e.target as Element | null)?.closest?.("button.agrandir");
    const svg = b?.nextElementSibling?.querySelector("svg");
    if (svg) ouvrirZoom(svg as SVGSVGElement, b!.nextElementSibling!.getAttribute("aria-label") ?? "Dessin");
  });
}

function ouvrirZoom(source: SVGSVGElement, titre: string): void {
  const copie = source.cloneNode(true) as SVGSVGElement;
  const vb0 = source.viewBox.baseVal;
  const base = vb0 && vb0.width ? { x: vb0.x, y: vb0.y, w: vb0.width, h: vb0.height } : (() => {
    const r = source.getBBox();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  })();
  let vb = { ...base };
  copie.removeAttribute("width");
  copie.removeAttribute("height");
  copie.setAttribute("preserveAspectRatio", "xMidYMid meet");

  const fen = document.createElement("dialog");
  fen.className = "fenetre-zoom";
  fen.setAttribute("aria-label", titre.replace(/\s*\(fais défiler si besoin\)/, ""));
  fen.innerHTML = `
    <div class="zoom-tete">
      <div class="ligne">
        <button class="btn discret" type="button" data-z="plus" aria-label="Zoomer">+</button>
        <button class="btn discret" type="button" data-z="moins" aria-label="Dézoomer">−</button>
        <button class="btn discret" type="button" data-z="tout">Tout voir</button>
      </div>
      <button class="btn" type="button" data-z="fermer">Fermer</button>
    </div>
    <p class="note zoom-aide">Glisse pour te déplacer, pince à deux doigts ou utilise la molette pour zoomer.</p>
    <div class="zoom-zone"></div>`;
  const zone = fen.querySelector<HTMLElement>(".zoom-zone")!;
  zone.append(copie);

  const appliquer = (): void => copie.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  const echelle = (): number => {
    const r = zone.getBoundingClientRect();
    return Math.max(vb.w / Math.max(1, r.width), vb.h / Math.max(1, r.height));
  };
  /** Zoom de facteur f autour du point (px, py) de la zone (pixels écran). */
  const zoomer = (f: number, px?: number, py?: number): void => {
    const r = zone.getBoundingClientRect();
    const k = echelle();
    const cx = vb.x + (px ?? r.width / 2) * k - (r.width * k - vb.w) / 2;
    const cy = vb.y + (py ?? r.height / 2) * k - (r.height * k - vb.h) / 2;
    const w = Math.min(base.w * 4, Math.max(base.w / 20, vb.w / f));
    const g = w / vb.w;
    vb = { x: cx - (cx - vb.x) * g, y: cy - (cy - vb.y) * g, w, h: vb.h * g };
    appliquer();
  };

  fen.addEventListener("click", (e) => {
    const z = (e.target as HTMLElement).closest<HTMLElement>("[data-z]")?.dataset.z;
    if (z === "fermer") fen.close();
    else if (z === "plus") zoomer(1.5);
    else if (z === "moins") zoomer(1 / 1.5);
    else if (z === "tout") {
      vb = { ...base };
      appliquer();
    }
  });
  zone.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const r = zone.getBoundingClientRect();
      zoomer(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top);
    },
    { passive: false },
  );
  const doigts = new Map<number, { x: number; y: number }>();
  let ecart = 0;
  zone.addEventListener("pointerdown", (e) => {
    zone.setPointerCapture(e.pointerId);
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (doigts.size === 2) {
      const [a, b] = [...doigts.values()];
      ecart = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  zone.addEventListener("pointermove", (e) => {
    const avant = doigts.get(e.pointerId);
    if (!avant) return;
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (doigts.size === 1) {
      const k = echelle();
      vb.x -= (e.clientX - avant.x) * k;
      vb.y -= (e.clientY - avant.y) * k;
      appliquer();
    } else if (doigts.size === 2) {
      const [a, b] = [...doigts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const r = zone.getBoundingClientRect();
      if (ecart > 0) zoomer(d / ecart, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      ecart = d;
    }
  });
  const lacher = (e: PointerEvent): void => {
    doigts.delete(e.pointerId);
    ecart = 0;
  };
  zone.addEventListener("pointerup", lacher);
  zone.addEventListener("pointercancel", lacher);
  fen.addEventListener("close", () => fen.remove());

  appliquer();
  document.body.append(fen);
  fen.showModal();
  fen.querySelector<HTMLElement>('[data-z="fermer"]')!.focus();
}
