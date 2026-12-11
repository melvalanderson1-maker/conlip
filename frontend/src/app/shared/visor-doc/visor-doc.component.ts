import {
  ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, effect, inject, input, output, signal, untracked, viewChild,
} from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { API } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { IaChatComponent } from '../ia-chat/ia-chat.component';

/** Word antiguo (.doc): pide al worker-ia que lo convierta y devuelve el .docx para mostrarlo */
export async function vistaWordAntiguo(token: string, idContrato: number, idArchivo: number): Promise<Blob> {
  const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  for (let i = 0; i < 80; i++) {
    const r = await fetch(`${API}/ia/documento/preparar`, {
      method: 'POST', headers: h, body: JSON.stringify({ id_contrato: idContrato, id_archivo: idArchivo }),
    });
    if (!r.ok) throw new Error('preparar');
    const j = await r.json();
    if (j.estado !== 'procesando') {
      const v = await fetch(`${API}/ia/documento/vista/${idArchivo}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!v.ok) throw new Error('vista');
      return v.blob();
    }
    await new Promise((res) => setTimeout(res, 1500));
  }
  throw new Error('tiempo');
}

@Component({
  selector: 'app-visor-doc',
  standalone: true,
  imports: [IaChatComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bg" (click)="cerrar.emit()">
      <div class="visor" [class.con-chat]="chat()" role="dialog" aria-modal="true" [attr.aria-label]="nombre()" (click)="$event.stopPropagation()">
        <header class="h">
          <h4 [title]="nombre()">{{ nombre() }}</h4>
          @if (chat()) {
            <div class="tabs" role="tablist">
              <button type="button" [class.on]="tab() === 'doc'" (click)="tab.set('doc')">Documento</button>
              <button type="button" [class.on]="tab() === 'chat'" (click)="tab.set('chat')">GIA</button>
            </div>
          }
          @if (puedeChat()) {
            <button type="button" class="ib ia" [class.on]="chat()" (click)="alternarChat()" title="GIA, tu guía para ganar" aria-label="Abrir GIA">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3M5 6v4M19 14v4M10 2v2M7 8H3M21 16h-4M11 3H9"/></svg>
            </button>
          }
          <a class="ib" [href]="url()" target="_blank" rel="noopener" aria-label="Abrir en pestaña nueva">↗</a>
          <button type="button" class="ib" (click)="cerrar.emit()" aria-label="Cerrar (Esc)">✕</button>
        </header>

        <div class="split" [class.m-chat]="chat() && tab() === 'chat'" [class.m-doc]="chat() && tab() === 'doc'">
          <div class="body">
            @if (mostrarCarga()) {
              <div class="carga" role="status"><i class="spin"></i><b>Abriendo documento…</b><small>{{ nombre() }}</small></div>
            }
            @switch (modo()) {
              @case ('pdf') {
                @if (!pdfFallo()) {
                  <div class="pdf-host" #pdfHost></div>
                } @else {
                  @for (v of [pdfVer()]; track v) {
                    @if (pdfUrl(); as u) { <iframe [src]="u" [title]="nombre()" (load)="cargando.set(false)"></iframe> }
                  }
                }
              }
              @case ('imagen') { <img [src]="url()" [alt]="nombre()" (load)="cargando.set(false)" (error)="cargando.set(false)" /> }
              @case ('docx') {
                <div class="docx-host" #docxHost></div>
                @if (error()) {
                  <div class="fb"><p>No se pudo mostrar este Word en pantalla.</p>
                    <a class="btn" [href]="url()" [attr.download]="nombre()">Descargar</a></div>
                }
              }
              @default {
                <div class="fb"><p>Este tipo de archivo no tiene vista previa.</p>
                  <a class="btn" [href]="url()" [attr.download]="nombre()">Descargar</a></div>
              }
            }
          </div>

          @if (chat() && puedeChat()) {
            <aside class="pane">
              <app-ia-chat [idContrato]="idContrato()!" [idArchivo]="idNum()" [nombre]="nombre()" (pagina)="irPagina($event)" />
            </aside>
          }
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host { --b:#fff; --t:#1d1e20; --m:#6d7081; --l:#dadce0; --f:#e6ece9; --p:#8b5cf6; }
    @media (prefers-color-scheme: dark) { :host { --b:#15171c; --t:#eceef3; --m:#9aa0b4; --l:#2e3240; --f:#0f1115; } }
    :host-context([data-theme="dark"]), :host-context(.dark), :host-context(.dark-theme), :host-context(.theme-dark) { --b:#15171c; --t:#eceef3; --m:#9aa0b4; --l:#2e3240; --f:#0f1115; }
    :host-context([data-theme="light"]), :host-context(.light), :host-context(.light-theme) { --b:#fff; --t:#1d1e20; --m:#6d7081; --l:#dadce0; --f:#e6ece9; }
    * { box-sizing: border-box; }
    .bg { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: 24px; background: rgb(8 12 24 / .75); backdrop-filter: blur(6px); }
    .visor { display: flex; flex-direction: column; width: min(1100px, 100%); height: min(90dvh, 920px); overflow: hidden; background: var(--b); color: var(--t); border-radius: 16px; box-shadow: 0 40px 100px -20px rgb(0 0 0 / .6); }
    .visor.con-chat { width: min(1500px, 100%); }
    .h { display: flex; align-items: center; gap: 6px; padding: 10px 12px; border-bottom: 1px solid var(--l); }
    .h h4 { flex: 1; min-width: 0; margin: 0 0 0 4px; font-size: .92rem; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ib { display: grid; place-items: center; width: 34px; height: 34px; border: 0; border-radius: 9px; background: transparent; color: var(--m); text-decoration: none; font-size: 16px; cursor: pointer; flex: none; }
    .ib:hover { background: rgb(128 128 128 / .15); color: var(--t); }
    .ib.ia { color: var(--p); } .ib.ia.on { background: rgb(139 92 246 / .16); }
    .tabs { display: none; gap: 2px; padding: 3px; border-radius: 999px; background: rgb(128 128 128 / .15); }
    .tabs button { height: 28px; padding: 0 12px; border: 0; border-radius: 999px; background: transparent; color: inherit; font: inherit; font-size: .76rem; font-weight: 700; cursor: pointer; }
    .tabs button.on { background: var(--p); color: #fff; }
    .split { flex: 1; min-height: 0; display: flex; }
    .body { flex: 1; min-width: 0; position: relative; background: var(--f); display: grid; place-items: center; }
    .body iframe { width: 100%; height: 100%; border: 0; background: #fff; }
    .body img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .docx-host { align-self: stretch; justify-self: stretch; width: 100%; height: 100%; overflow: auto; }
    :host ::ng-deep .docx-host .docx-wrapper { background: transparent !important; padding: 16px !important; }
    :host ::ng-deep .docx-host .docx-wrapper > section.docx { margin: 0 auto 16px; box-shadow: 0 2px 12px rgb(0 0 0 / .2); }
    :host ::ng-deep .docx-host .docx-wrapper > section.docx.flash { outline: 4px solid var(--p); outline-offset: 3px; }
    /* Visor PDF propio (pdf.js) */
    .pdf-host { position: absolute; inset: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;
      display: flex; flex-direction: column; align-items: center; gap: 18px; padding: 16px; }
    :host ::ng-deep .pdf-host .pdf-pag { position: relative; flex: none; width: min(100%, 900px); background: #fff; border-radius: 2px;
      box-shadow: 0 2px 12px rgb(0 0 0 / .2); outline: 4px solid transparent; outline-offset: 3px; transition: outline-color .35s; }
    :host ::ng-deep .pdf-host .pdf-pag.flash { outline-color: var(--p); }
    :host ::ng-deep .pdf-host .pdf-pag canvas { display: block; width: 100%; height: 100%; }
    :host ::ng-deep .pdf-host .pdf-pag::after { content: 'Pág. ' attr(data-n); position: absolute; right: 8px; bottom: 8px; padding: 2px 8px;
      border-radius: 999px; background: rgb(0 0 0 / .55); color: #fff; font-size: .68rem; font-weight: 700; pointer-events: none; }
    .pane { width: clamp(380px, 40vw, 660px); flex: none; min-height: 0; display: flex; border-left: 1px solid var(--l); }
    .carga { position: absolute; inset: 0; z-index: 2; display: grid; place-content: center; justify-items: center; gap: 8px; background: var(--f); text-align: center; }
    .carga small { color: var(--m); max-width: 300px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .spin { width: 32px; height: 32px; border-radius: 50%; border: 3px solid rgb(139 92 246 / .25); border-top-color: var(--p); animation: g .8s linear infinite; }
    @keyframes g { to { transform: rotate(360deg); } }
    .fb { display: grid; gap: 10px; justify-items: center; padding: 24px; text-align: center; }
    .btn { display: inline-block; padding: 10px 18px; border-radius: 10px; background: var(--p); color: #fff; font-weight: 700; text-decoration: none; }
    @media (max-width: 900px) {
      .bg { padding: 0; } .visor { height: 100dvh; border-radius: 0; }
      .tabs { display: inline-flex; } .pane { width: 100%; border-left: 0; }
      .split.m-chat .body { display: none; } .split.m-doc .pane { display: none; }
      .pdf-host { padding: 10px; gap: 12px; }
    }
    @media (prefers-reduced-motion: reduce) { * { animation-duration: 2s !important; } }
  `],
})
export class VisorDocComponent implements OnDestroy {
  private readonly sanitizer = inject(DomSanitizer);
  private readonly auth = inject(AuthService);

  readonly nombre = input.required<string>();
  readonly url = input.required<string>();
  readonly tipo = input.required<'pdf' | 'imagen' | 'docx' | 'otro'>();
  readonly id = input<number | string | null>(null);
  readonly idContrato = input<number | null>(null);
  readonly conChat = input<boolean>(false);
  readonly cerrar = output<void>();

  readonly chat = signal(false);
  readonly tab = signal<'doc' | 'chat'>('doc');
  readonly frag = signal('');
  readonly pdfVer = signal(0);
  readonly pdfFallo = signal(false);
  readonly cargando = signal(true);
  readonly error = signal(false);
  readonly wordFallo = signal(false);
  readonly host = viewChild<ElementRef<HTMLElement>>('docxHost');
  readonly pdfHost = viewChild<ElementRef<HTMLElement>>('pdfHost');

  private pdfDoc: PDFDocumentProxy | null = null;
  private obs: IntersectionObserver | null = null;
  private pendiente = 0;
  private blobUrl: string | null = null;

  readonly puedeChat = computed(() => !!this.id() && !!this.idContrato());
  /** Word con datos del contrato -> se muestra como PDF (mismas páginas que el chat). Si falla, vuelve a docx-preview */
  readonly modo = computed<'pdf' | 'imagen' | 'docx' | 'otro'>(() => {
    const t = this.tipo();
    return t === 'docx' && this.puedeChat() && !this.wordFallo() ? 'pdf' : t;
  });
  readonly idNum = computed(() => Number(this.id() ?? 0));
  readonly mostrarCarga = computed(() => this.cargando() && this.tipo() !== 'otro');
  readonly pdfUrl = computed<SafeResourceUrl | null>(() => {
    if (this.tipo() !== 'pdf') return null;
    const f = this.frag();
    return this.sanitizer.bypassSecurityTrustResourceUrl(f ? `${this.url()}#${f}` : this.url());
  });

  constructor() {
    effect(() => {
      const c = this.conChat() && this.puedeChat();
      untracked(() => { this.chat.set(c); this.tab.set(c && window.innerWidth <= 900 ? 'chat' : 'doc'); });
    });
    // PDF (y Word convertido a PDF): se pinta con pdf.js para poder saltar a cualquier página
    effect(() => {
      const h = this.pdfHost();
      if (this.modo() !== 'pdf' || !h) return;
      this.url(); this.id(); this.idContrato();
      untracked(() => { void this.abrirPdf(h.nativeElement); });
    });
    effect(() => {
      const h = this.host();
      if (this.modo() !== 'docx' || !h) return;
      const u = this.url(), n = this.nombre(), id = this.id(), ic = this.idContrato();
      untracked(() => { void this.pintar(h.nativeElement, u, n, id, ic); });
    });
  }

  ngOnDestroy(): void {
    this.obs?.disconnect();
    void this.pdfDoc?.destroy();
    if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
  }

  alternarChat(): void {
    const on = !this.chat();
    this.chat.set(on);
    this.tab.set(on && window.innerWidth <= 900 ? 'chat' : 'doc');
  }

  /** Clic en una cita "Pág. N" del chat */
  irPagina(n: number): void {
    console.log('[GIA] ir a página', n, '| tipo:', this.tipo(), '| visor:', this.pdfFallo() ? 'navegador (iframe)' : 'pdf.js');
    if (n < 1) return;
    this.tab.set('doc');                       // en móvil cambia a la pestaña Documento
    const m = this.modo();
    if (m === 'docx') { this.irWord(n); return; }
    if (m !== 'pdf') return;
    if (this.pdfFallo()) {                     // respaldo: visor del navegador
      this.frag.set(`page=${n}`);
      this.pdfVer.update(v => v + 1);
      this.cargando.set(true);
      return;
    }
    this.irA(n);
  }

  /** Word: desliza hasta la hoja n y la resalta */
  private irWord(n: number, intento = 0): void {
    const host = this.host()?.nativeElement;
    const hojas = host?.querySelectorAll<HTMLElement>('section.docx');
    if (!host || !hojas?.length || host.clientHeight === 0) {
      if (intento < 40) setTimeout(() => this.irWord(n, intento + 1), 100);
      return;
    }
    const hoja = hojas[Math.min(n, hojas.length) - 1];
    const destino = hoja.getBoundingClientRect().top - host.getBoundingClientRect().top + host.scrollTop - 12;
    host.scrollTo({ top: Math.max(0, destino), behavior: 'smooth' });
    hoja.classList.remove('flash');
    void hoja.offsetWidth;
    hoja.classList.add('flash');
    setTimeout(() => hoja.classList.remove('flash'), 1400);
  }

  // ---------- Visor PDF con pdf.js ----------
  private async abrirPdf(el: HTMLElement): Promise<void> {
    let u = this.url();
    if (this.tipo() === 'docx') {                 // Word: pide al backend el PDF ya convertido
      try {
        const blob = await vistaWordAntiguo(this.auth.token() ?? '', this.idContrato()!, Number(this.id()));
        if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
        this.blobUrl = URL.createObjectURL(blob);
        u = this.blobUrl;
      } catch {
        this.wordFallo.set(true);                 // respaldo: docx-preview
        return;
      }
    }
    await this.cargarPdf(el, u);
  }
  private async cargarPdf(el: HTMLElement, url: string): Promise<void> {
    this.obs?.disconnect();
    try { await this.pdfDoc?.destroy(); } catch { /* nada */ }
    this.pdfDoc = null;
    el.innerHTML = '';
    try {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('assets/pdfjs/pdf.worker.min.js', document.baseURI).href;
      const doc = await pdfjs.getDocument({ url, isEvalSupported: false }).promise;
      this.pdfDoc = doc;
      this.obs = new IntersectionObserver((ents) => {
        for (const e of ents) {
          if (!e.isIntersecting) continue;
          this.obs?.unobserve(e.target);
          void this.pintarPag(e.target as HTMLElement);
        }
      }, { root: el, rootMargin: '900px 0px' });
      for (let i = 1; i <= doc.numPages; i++) {
        const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
        const d = document.createElement('div');
        d.className = 'pdf-pag';
        d.dataset['n'] = String(i);
        d.style.aspectRatio = `${vp.width} / ${vp.height}`;
        el.appendChild(d);
        this.obs.observe(d);
        if (i === 1) this.cargando.set(false);
      }
      if (this.pendiente) this.irA(this.pendiente);
    } catch (e) {
      console.warn('pdf.js no pudo abrir el PDF', e);
      if (this.tipo() === 'docx') this.wordFallo.set(true);   // Word: vuelve a docx-preview
      else this.pdfFallo.set(true);                           // PDF: visor del navegador
    }
  }

  private async pintarPag(d: HTMLElement): Promise<void> {
    const doc = this.pdfDoc;
    if (!doc || d.querySelector('canvas')) return;
    const p = await doc.getPage(Number(d.dataset['n']));
    const base = p.getViewport({ scale: 1 });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = p.getViewport({ scale: ((d.clientWidth || 800) / base.width) * dpr });
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width);
    c.height = Math.floor(vp.height);
    d.appendChild(c);
    await p.render({ canvasContext: c.getContext('2d')!, viewport: vp }).promise;
  }

  /** Desliza el visor hasta la hoja n y la resalta (reintenta si aún carga o el panel está oculto) */
  private irA(n: number, intento = 0): void {
    if (this.pdfDoc && n > this.pdfDoc.numPages) {
      console.warn('[GIA] el PDF solo tiene', this.pdfDoc.numPages, 'páginas');
      return;
    }
    const host = this.pdfHost()?.nativeElement;
    const pag = host?.querySelector<HTMLElement>(`.pdf-pag[data-n="${n}"]`);
    if (!host || !pag || host.clientHeight === 0) {
      this.pendiente = n;
      if (intento < 40) setTimeout(() => this.irA(n, intento + 1), 100);   // reintenta hasta 4 s
      return;
    }
    this.pendiente = 0;
    const destino = Math.max(0, pag.offsetTop - 12);
    if (Math.abs(host.scrollTop - destino) > host.clientHeight * 3) {      // muy lejos: salta cerca
      host.scrollTop = destino > host.scrollTop ? destino - host.clientHeight : destino + host.clientHeight;
    }
    host.scrollTo({ top: destino, behavior: 'smooth' });                   // y termina suave
    pag.classList.remove('flash');
    void pag.offsetWidth;
    pag.classList.add('flash');
    setTimeout(() => pag.classList.remove('flash'), 1400);
  }

  // ---------- Word ----------
  private async pintar(el: HTMLElement, url: string, nombre: string, id: number | string | null, idc: number | null): Promise<void> {
    this.error.set(false);
    try {
      let blob: Blob;
      if (/\.doc$/i.test(nombre)) {
        if (!id || !idc) throw new Error('sin datos');
        blob = await vistaWordAntiguo(this.auth.token() ?? '', idc, Number(id));
      } else {
        const r = await fetch(url);
        if (!r.ok) throw new Error('descarga');
        blob = await r.blob();
      }
      const { renderAsync } = await import('docx-preview');
      el.innerHTML = '';
      await renderAsync(blob, el, undefined, { inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false });
    } catch {
      this.error.set(true);
    } finally {
      this.cargando.set(false);
    }
  }
}