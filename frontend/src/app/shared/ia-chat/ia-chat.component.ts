import {
  ChangeDetectionStrategy, Component, ElementRef, inject, input, output, signal, untracked, viewChild, effect,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { API } from '../../core/api';
import { AuthService } from '../../core/auth.service';

interface Msg { rol: 'user' | 'assistant'; texto: string; error?: boolean; }
interface Plantilla { id: number; titulo: string; instrucciones: string; compartida: number; es_mia: boolean; base: boolean; autor: string; }
interface FormPl { id: number; titulo: string; instrucciones: string; compartida: boolean; }

@Component({
  selector: 'app-ia-chat',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="h">
      <span class="wand" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3M5 6v4M19 14v4M10 2v2M7 8H3M21 16h-4M11 3H9"/></svg>
      </span>
      <div class="h-t"><b>Copiloto</b><small>{{ nombre() }}</small></div>
      @if (estado() === 'listo') { <span class="pill">{{ paginas() }} págs.</span> }
    </header>

    <div class="lista" #lista (click)="clic($event)">
      @switch (estado()) {
        @case ('preparando') {
          <div class="centro"><i class="spin"></i><b>Leyendo el documento…</b><small>La primera vez toma unos segundos</small></div>
        }
        @case ('sin_texto') {
          <div class="centro"><b>No pude leer este documento</b><small>Parece una imagen escaneada. Por ahora solo leo PDFs con texto y archivos Word.</small></div>
        }
        @case ('error') {
          <div class="centro"><b>No se pudo preparar el documento</b><small>{{ errorMsg() }}</small>
            <button type="button" class="btn" (click)="iniciar()">Reintentar</button></div>
        }
        @default {
          @if (!msgs().length) {
            <div class="bienv">
              <b>¡Hola! Ya leí el documento.</b>
              <p>Pregúntame lo que necesites o empieza con un atajo:</p>
              <div class="atajos">
                @for (p of rapidas(); track p.id) {
                  <button type="button" class="atajo" (click)="enviar(p.instrucciones)">{{ p.titulo }}</button>
                }
              </div>
            </div>
          }
          @for (m of msgs(); track $index) {
            <div class="m" [class.u]="m.rol === 'user'" [class.err]="m.error">
              @if (m.rol === 'assistant' && !m.texto) {
                <span class="dots"><i></i><i></i><i></i></span>
              } @else {
                <div class="tx" [innerHTML]="html(m)"></div>
              }
              @if (m.texto && !escribiendo()) {
                <div class="acc">
                  @if (m.rol === 'assistant' && !m.error) { <button type="button" (click)="copiar(m.texto)">Copiar</button> }
                  @if (m.rol === 'user') { <button type="button" (click)="abrirForm(undefined, m.texto)">☆ Guardar como plantilla</button> }
                </div>
              }
            </div>
          }
        }
      }
    </div>

    @if (menuPl()) {
      <div class="menu" role="dialog" aria-label="Plantillas">
        @if (form(); as f) {
          <div class="pf">
            <b>{{ f.id ? 'Editar plantilla' : 'Nueva plantilla' }}</b>
            <input maxlength="40" placeholder="Título (ej.: Riesgos para mi empresa)" [value]="f.titulo" (input)="setForm('titulo', $any($event.target).value)" />
            <textarea rows="5" maxlength="2000" placeholder="Qué quieres que haga la IA con el documento…" [value]="f.instrucciones" (input)="setForm('instrucciones', $any($event.target).value)"></textarea>
            <label class="chk"><input type="checkbox" [checked]="f.compartida" (change)="setForm('compartida', $any($event.target).checked)" /> Compartir con mi empresa</label>
            @if (plError()) { <span class="e">{{ plError() }}</span> }
            <div class="fila">
              <button type="button" class="btn ghost" (click)="form.set(null)">Cancelar</button>
              <button type="button" class="btn pri" [disabled]="f.titulo.trim().length < 2 || f.instrucciones.trim().length < 5" (click)="guardarPl()">Guardar</button>
            </div>
          </div>
        } @else {
          <div class="mhead"><b>Plantillas</b><button type="button" class="btn ghost" (click)="abrirForm()">+ Nueva</button></div>
          <div class="mlist">
            @for (p of plantillas(); track p.id) {
              <div class="pl">
                <button type="button" class="pl-b" (click)="enviar(p.instrucciones)" [title]="p.instrucciones">
                  <b>{{ p.titulo }}</b><small>{{ p.instrucciones }}</small>
                </button>
                @if (p.es_mia && !p.base) {
                  <button type="button" class="ic" (click)="abrirForm(p)" aria-label="Editar">✎</button>
                  <button type="button" class="ic" (click)="borrarPl(p)" aria-label="Borrar">✕</button>
                }
              </div>
            }
          </div>
        }
      </div>
    }

    <footer class="f">
      <button type="button" class="btn ghost pl-t" [class.on]="menuPl()" (click)="menuPl.set(!menuPl()); form.set(null)">Plantillas</button>
      <textarea rows="1" placeholder="Pregunta sobre el documento…" [value]="entrada()" [disabled]="estado() !== 'listo'"
                (input)="entrada.set($any($event.target).value)" (keydown.enter)="onEnter($event)"></textarea>
      @if (escribiendo()) {
        <button type="button" class="send stop" (click)="detener()" aria-label="Detener">■</button>
      } @else {
        <button type="button" class="send" [disabled]="estado() !== 'listo' || !entrada().trim()" (click)="enviar()" aria-label="Enviar">➤</button>
      }
    </footer>
    <small class="aviso">La IA puede equivocarse. Verifica con las bases oficiales.</small>
  `,
  styles: [`
    :host { --b:#fff; --b2:#f4f5f8; --t:#1d1e20; --m:#6d7081; --l:#dadce0; --p:#673de6; --ps:#ebe4ff; --pt:#5025d1; --ok:#12b76a; --er:#d63163;
      position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; background: var(--b); color: var(--t); font: inherit; }
    @media (prefers-color-scheme: dark) { :host { --b:#15171c; --b2:#20232b; --t:#eceef3; --m:#9aa0b4; --l:#2e3240; --p:#8f6df0; --ps:#2a2347; --pt:#c9b8ff; } }
    :host-context([data-theme="dark"]), :host-context(.dark), :host-context(.dark-theme), :host-context(.theme-dark) { --b:#15171c; --b2:#20232b; --t:#eceef3; --m:#9aa0b4; --l:#2e3240; --p:#8f6df0; --ps:#2a2347; --pt:#c9b8ff; }
    :host-context([data-theme="light"]), :host-context(.light), :host-context(.light-theme) { --b:#fff; --b2:#f4f5f8; --t:#1d1e20; --m:#6d7081; --l:#dadce0; --p:#673de6; --ps:#ebe4ff; --pt:#5025d1; }
    * { box-sizing: border-box; }
    .h { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--l); }
    .wand { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; background: linear-gradient(135deg, #673de6, #e0457b); color: #fff; flex: none; }
    .h-t { display: flex; flex-direction: column; min-width: 0; flex: 1; line-height: 1.2; }
    .h-t b { font-size: .92rem; }
    .h-t small { font-size: .7rem; color: var(--m); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pill { padding: 3px 10px; border-radius: 999px; background: var(--ps); color: var(--pt); font-size: .68rem; font-weight: 800; white-space: nowrap; }
    .lista { flex: 1; min-height: 0; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 12px; scroll-behavior: smooth; }
    .centro { margin: auto; display: grid; gap: 8px; justify-items: center; text-align: center; padding: 20px; }
    .centro small { color: var(--m); font-size: .8rem; }
    .spin { width: 30px; height: 30px; border-radius: 50%; border: 3px solid var(--ps); border-top-color: var(--p); animation: g .8s linear infinite; }
    @keyframes g { to { transform: rotate(360deg); } }
    .bienv { display: grid; gap: 6px; }
    .bienv p { margin: 0; color: var(--m); font-size: .84rem; }
    .atajos { display: grid; gap: 8px; margin-top: 6px; }
    .atajo { text-align: left; padding: 11px 14px; border: 1px solid var(--l); border-radius: 12px; background: var(--b2); color: var(--t); font: inherit; font-size: .84rem; font-weight: 600; cursor: pointer; transition: border-color .15s, background .15s; }
    .atajo:hover { border-color: var(--p); background: var(--ps); }
    .m { max-width: 94%; display: grid; gap: 4px; align-self: flex-start; }
    .m.u { align-self: flex-end; }
    .tx { padding: 10px 13px; border-radius: 14px; background: var(--b2); font-size: .86rem; line-height: 1.5; overflow-wrap: anywhere; }
    .m.u .tx { background: var(--p); color: #fff; border-bottom-right-radius: 4px; }
    .m.err .tx { background: color-mix(in srgb, var(--er) 14%, var(--b)); color: var(--er); }
    .tx :is(p, ul, ol, h5) { margin: 0 0 6px; } .tx :last-child { margin-bottom: 0; }
    .tx ul, .tx ol { padding-left: 20px; } .tx h5 { font-size: .9rem; }
    .tx code { padding: 1px 5px; border-radius: 5px; background: var(--ps); font-size: .8rem; }
    .tw { overflow-x: auto; margin: 6px 0; } .tx table { border-collapse: collapse; font-size: .78rem; min-width: 100%; }
    .tx th, .tx td { padding: 5px 8px; border: 1px solid var(--l); text-align: left; vertical-align: top; } .tx th { background: var(--ps); color: var(--pt); }
    .tx a.cita { display: inline-block; padding: 0 7px; border-radius: 999px; background: var(--ps); color: var(--pt); font-size: .72rem; font-weight: 800; text-decoration: none; }
    .tx a.cita:hover { background: var(--p); color: #fff; }
    .acc { display: flex; gap: 8px; } .m.u .acc { justify-content: flex-end; }
    .acc button { border: 0; background: none; color: var(--m); font: inherit; font-size: .7rem; font-weight: 700; cursor: pointer; padding: 0; }
    .acc button:hover { color: var(--p); }
    .dots { display: inline-flex; gap: 4px; padding: 12px 14px; border-radius: 14px; background: var(--b2); }
    .dots i { width: 7px; height: 7px; border-radius: 50%; background: var(--m); animation: b 1s infinite; }
    .dots i:nth-child(2) { animation-delay: .15s; } .dots i:nth-child(3) { animation-delay: .3s; }
    @keyframes b { 0%, 80%, 100% { opacity: .3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }
    .menu { position: absolute; left: 10px; right: 10px; bottom: 74px; max-height: 70%; display: flex; flex-direction: column; border: 1px solid var(--l); border-radius: 16px; background: var(--b); box-shadow: 0 16px 40px rgb(0 0 0 / .25); z-index: 5; overflow: hidden; }
    .mhead { display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; border-bottom: 1px solid var(--l); }
    .mlist { overflow-y: auto; padding: 6px; display: grid; gap: 4px; }
    .pl { display: flex; align-items: center; gap: 2px; }
    .pl-b { flex: 1; min-width: 0; text-align: left; padding: 8px 10px; border: 0; border-radius: 10px; background: transparent; color: var(--t); font: inherit; cursor: pointer; display: grid; gap: 2px; }
    .pl-b:hover { background: var(--ps); }
    .pl-b b { font-size: .82rem; } .pl-b small { color: var(--m); font-size: .72rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ic { width: 26px; height: 26px; border: 0; border-radius: 50%; background: none; color: var(--m); cursor: pointer; } .ic:hover { background: var(--ps); }
    .pf { display: grid; gap: 8px; padding: 12px; overflow-y: auto; }
    .pf input:not([type=checkbox]), .pf textarea, .f textarea { width: 100%; padding: 9px 12px; border: 1px solid var(--l); border-radius: 10px; background: var(--b2); color: var(--t); font: inherit; font-size: .86rem; outline: none; resize: none; }
    .pf input:focus, .pf textarea:focus, .f textarea:focus { border-color: var(--p); box-shadow: 0 0 0 3px color-mix(in srgb, var(--p) 25%, transparent); }
    .chk { display: flex; gap: 6px; align-items: center; font-size: .78rem; color: var(--m); } .e { color: var(--er); font-size: .76rem; }
    .fila { display: flex; justify-content: flex-end; gap: 8px; }
    .f { display: flex; align-items: flex-end; gap: 8px; padding: 10px 12px 4px; border-top: 1px solid var(--l); }
    .f textarea { flex: 1; min-height: 40px; max-height: 120px; font-size: 16px; }
    .btn { height: 38px; padding: 0 14px; border: 1px solid var(--l); border-radius: 10px; background: var(--b); color: var(--t); font: inherit; font-size: .8rem; font-weight: 700; cursor: pointer; white-space: nowrap; }
    .btn.ghost { background: transparent; } .btn.pri { background: var(--p); border-color: var(--p); color: #fff; } .btn:disabled { opacity: .45; cursor: not-allowed; }
    .pl-t.on { background: var(--ps); color: var(--pt); border-color: var(--p); }
    .send { width: 40px; height: 40px; border: 0; border-radius: 12px; background: var(--p); color: #fff; font-size: 15px; cursor: pointer; flex: none; } .send:disabled { opacity: .4; cursor: not-allowed; } .send.stop { background: var(--er); }
    .aviso { display: block; padding: 2px 14px 8px; text-align: center; color: var(--m); font-size: .66rem; }
    @media (max-width: 520px) { .f { padding: 8px; } .btn.pl-t { padding: 0 10px; } .menu { left: 6px; right: 6px; } }
    @media (prefers-reduced-motion: reduce) { * { animation-duration: 2s !important; scroll-behavior: auto !important; } }
  `],
})
export class IaChatComponent {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  readonly idContrato = input.required<number>();
  readonly idArchivo = input.required<number>();
  readonly nombre = input<string>('');
  readonly pagina = output<number>();

  readonly estado = signal<'preparando' | 'listo' | 'sin_texto' | 'error'>('preparando');
  readonly paginas = signal(0);
  readonly errorMsg = signal('');
  readonly msgs = signal<Msg[]>([]);
  readonly entrada = signal('');
  readonly escribiendo = signal(false);
  readonly plantillas = signal<Plantilla[]>([]);
  readonly menuPl = signal(false);
  readonly form = signal<FormPl | null>(null);
  readonly plError = signal('');
  readonly lista = viewChild<ElementRef<HTMLElement>>('lista');
  private ctl: AbortController | null = null;

  constructor() {
    effect(() => { this.idArchivo(); untracked(() => { this.msgs.set([]); this.iniciar(); }); });
    this.cargarPl();
  }

  rapidas(): Plantilla[] { return this.plantillas().filter(p => p.base).slice(0, 4); }

  iniciar(): void {
    this.estado.set('preparando');
    this.http.post<{ estado: string; paginas: number }>(`${API}/ia/documento/preparar`, {
      id_contrato: this.idContrato(), id_archivo: this.idArchivo(),
    }).subscribe({
      next: (r) => { this.paginas.set(r.paginas); this.estado.set(r.estado === 'ok' ? 'listo' : 'sin_texto'); },
      error: (e) => { this.errorMsg.set(typeof e?.error?.detail === 'string' ? e.error.detail : 'Error de conexión.'); this.estado.set('error'); },
    });
  }

  // ---------- Chat con streaming ----------
  onEnter(ev: Event): void {
    const k = ev as KeyboardEvent;
    if (k.shiftKey) return;
    k.preventDefault();
    void this.enviar();
  }

  async enviar(texto?: string): Promise<void> {
    const q = (texto ?? this.entrada()).trim();
    if (!q || this.escribiendo() || this.estado() !== 'listo') return;
    this.entrada.set('');
    this.menuPl.set(false);
    const hist = [...this.msgs().filter(m => !m.error && m.texto.trim()), { rol: 'user' as const, texto: q.slice(0, 4000) }];
    this.msgs.set([...this.msgs(), { rol: 'user', texto: q }, { rol: 'assistant', texto: '' }]);
    this.escribiendo.set(true);
    this.bajar();
    this.ctl = new AbortController();
    try {
      const r = await fetch(`${API}/ia/documento/chat`, {
        method: 'POST', signal: this.ctl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.auth.token() ?? ''}` },
        body: JSON.stringify({ id_contrato: this.idContrato(), id_archivo: this.idArchivo(), mensajes: hist }),
      });
      if (!r.ok || !r.body) {
        const e = await r.json().catch(() => null);
        throw new Error(typeof e?.detail === 'string' ? e.detail : 'No se pudo consultar a la IA.');
      }
      const rd = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const ev = buf.slice(0, i); buf = buf.slice(i + 2);
          if (!ev.startsWith('data: ')) continue;
          const j = JSON.parse(ev.slice(6));
          if (j.t) { this.agregar(j.t); this.bajar(); }
          if (j.error) throw new Error(j.error);
        }
      }
    } catch (e: any) {
      if (e?.name !== 'AbortError') this.fallar(e?.message ?? 'Error inesperado.');
    } finally {
      this.escribiendo.set(false);
    }
  }

  private agregar(t: string): void {
    this.msgs.update(m => m.map((x, k) => (k === m.length - 1 ? { ...x, texto: x.texto + t } : x)));
  }
  private fallar(txt: string): void {
    this.msgs.update(m => m.map((x, k) => (k === m.length - 1 ? { ...x, texto: '⚠️ ' + txt, error: true } : x)));
  }
  detener(): void { this.ctl?.abort(); }
  copiar(t: string): void { navigator.clipboard?.writeText(t).catch(() => undefined); }
  private bajar(): void {
    setTimeout(() => { const el = this.lista()?.nativeElement; if (el) el.scrollTop = el.scrollHeight; });
  }

  clic(ev: MouseEvent): void {
    const a = (ev.target as HTMLElement).closest('a.cita');
    if (!a) return;
    ev.preventDefault();
    const n = Number((a.getAttribute('href') ?? '').replace('#p', ''));
    if (n > 0) this.pagina.emit(n);
  }

  // ---------- Plantillas ----------
  cargarPl(): void {
    this.http.get<Plantilla[]>(`${API}/ia/plantillas`).subscribe({ next: (l) => this.plantillas.set(l), error: () => undefined });
  }
  abrirForm(p?: Plantilla, texto?: string): void {
    this.plError.set('');
    this.form.set({ id: p?.id ?? 0, titulo: p?.titulo ?? '', instrucciones: p?.instrucciones ?? texto ?? '', compartida: p ? p.compartida === 1 : true });
    this.menuPl.set(true);
  }
  setForm(k: keyof FormPl, v: any): void { const f = this.form(); if (f) this.form.set({ ...f, [k]: v }); }
  guardarPl(): void {
    const f = this.form(); if (!f) return;
    const body = { titulo: f.titulo.trim(), instrucciones: f.instrucciones.trim(), compartida: f.compartida };
    const req = f.id ? this.http.put(`${API}/ia/plantillas/${f.id}`, body) : this.http.post(`${API}/ia/plantillas`, body);
    req.subscribe({
      next: () => { this.form.set(null); this.cargarPl(); },
      error: (e) => this.plError.set(typeof e?.error?.detail === 'string' ? e.error.detail : 'No se pudo guardar.'),
    });
  }
  borrarPl(p: Plantilla): void {
    if (!confirm(`¿Borrar la plantilla "${p.titulo}"?`)) return;
    this.http.delete(`${API}/ia/plantillas/${p.id}`).subscribe({ next: () => this.cargarPl(), error: () => undefined });
  }

  // ---------- Markdown seguro (se escapa el HTML antes de formatear) ----------
  html(m: Msg): string { return m.rol === 'user' ? this.esc(m.texto).replace(/\n/g, '<br>') : this.md(m.texto); }
  private esc(s: string): string { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  private inl(s: string): string {
    return this.esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\[P[áa]gs?\.?\s*(\d+)[^\]]*\]/gi, '<a class="cita" href="#p$1">Pág. $1</a>');
  }
  private md(src: string): string {
    let o = '', lst = '', tb: string[] = [];
    const cl = () => { if (lst) { o += `</${lst}>`; lst = ''; } };
    const ct = () => {
      if (!tb.length) return;
      const rows = tb.filter(r => !/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(r));
      const cells = (r: string) => r.trim().replace(/^\||\|$/g, '').split('|').map(c => this.inl(c.trim()));
      o += '<div class="tw"><table>' + rows.map((r, i) => `<tr>${cells(r).map(c => (i === 0 ? `<th>${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`).join('') + '</table></div>';
      tb = [];
    };
    for (const raw of src.split('\n')) {
      const l = raw.trimEnd();
      let m: RegExpExecArray | null;
      if (/^\s*\|/.test(l)) { cl(); tb.push(l); continue; }
      ct();
      if ((m = /^\s*[-*•]\s+(.*)/.exec(l))) { if (lst !== 'ul') { cl(); o += '<ul>'; lst = 'ul'; } o += `<li>${this.inl(m[1])}</li>`; }
      else if ((m = /^\s*\d+[.)]\s+(.*)/.exec(l))) { if (lst !== 'ol') { cl(); o += '<ol>'; lst = 'ol'; } o += `<li>${this.inl(m[1])}</li>`; }
      else if ((m = /^#{1,4}\s+(.*)/.exec(l))) { cl(); o += `<h5>${this.inl(m[1])}</h5>`; }
      else if (!l.trim()) { cl(); }
      else { cl(); o += `<p>${this.inl(l)}</p>`; }
    }
    cl(); ct();
    return o;
  }
}