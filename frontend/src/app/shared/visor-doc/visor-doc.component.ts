import {
  ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild,
} from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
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
            @switch (tipo()) {
              @case ('pdf') {
                @for (v of [pdfVer()]; track v) {
                  @if (pdfUrl(); as u) { <iframe [src]="u" [title]="nombre()" (load)="cargando.set(false)"></iframe> }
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
    }
    @media (prefers-reduced-motion: reduce) { * { animation-duration: 2s !important; } }
  `],
})
export class VisorDocComponent {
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
  readonly cargando = signal(true);
  readonly error = signal(false);
  readonly host = viewChild<ElementRef<HTMLElement>>('docxHost');

  readonly puedeChat = computed(() => !!this.id() && !!this.idContrato());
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
    effect(() => {
      const h = this.host();
      if (this.tipo() !== 'docx' || !h) return;
      const u = this.url(), n = this.nombre(), id = this.id(), ic = this.idContrato();
      untracked(() => { void this.pintar(h.nativeElement, u, n, id, ic); });
    });
  }

  alternarChat(): void {
    const on = !this.chat();
    this.chat.set(on);
    this.tab.set(on && window.innerWidth <= 900 ? 'chat' : 'doc');
  }

  irPagina(n: number): void {
    if (this.tipo() !== 'pdf' || n < 1) return;
    this.frag.set(`page=${n}`);
    this.pdfVer.update(v => v + 1);   // recrea el iframe -> abre directo en esa página
    this.cargando.set(true);
    this.tab.set('doc');              // en móvil cambia a la pestaña Documento
  }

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
      await renderAsync(blob, el, undefined, { inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true });
    } catch {
      this.error.set(true);
    } finally {
      this.cargando.set(false);
    }
  }
}