import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { IconComponent } from '../../shared/icon.component';

export interface SesionAgenda {
  id: number; inicio: string; fin: string; estado: 'programada' | 'realizada' | 'no_asistio' | 'cancelada';
  asesor: string; enlace: string; servicio: string;
}

const ZONA = 'America/Lima';
const NOMBRES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const ESTADO: Record<string, string> = { programada: 'Programada', realizada: 'Realizada', no_asistio: 'No asististe', cancelada: 'Cancelada' };

const hoyISO = (): string => new Date().toLocaleDateString('en-CA', { timeZone: ZONA });
const diaDe = (iso: string): string => new Date(iso).toLocaleDateString('en-CA', { timeZone: ZONA });
const fechaIcs = (iso: string): string => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const escIcs = (t: string): string => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

@Component({
  selector: 'app-mi-calendario',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mc">
      <div class="mc-cab">
        <div class="nav">
          <button type="button" class="btn ico" aria-label="Mes anterior" (click)="cambiar(-1)"><app-icon name="left" [size]="16" /></button>
          <b class="tit" aria-live="polite">{{ titulo() }}</b>
          <button type="button" class="btn ico" aria-label="Mes siguiente" (click)="cambiar(1)"><app-icon name="right" [size]="16" /></button>
          <button type="button" class="btn" (click)="irHoy()">Hoy</button>
        </div>
        <button type="button" class="btn dl" [disabled]="!proximas().length" (click)="descargar(proximas(), 'mis-sesiones.ics')">
          <app-icon name="calendar" [size]="15" /> Descargar mi calendario (.ics)
        </button>
      </div>

      <div class="mc-body">
        <div class="cal">
          <div class="sem">@for (n of nombres; track n) { <span>{{ n }}</span> }</div>
          <div class="mes">
            @for (c of celdas(); track c.clave) {
              <button type="button" class="dia" [class.fuera]="c.fuera" [class.hoy]="c.clave === hoy()" [class.sel]="c.clave === sel()"
                      [attr.aria-pressed]="c.clave === sel()" [attr.aria-label]="c.clave" (click)="sel.set(c.clave)">
                <span class="n">{{ c.num }}</span>
                @for (s of delDia(c.clave).slice(0, 2); track s.id) {
                  <span class="pil" [class.hecha]="s.estado === 'realizada'" [class.falta]="s.estado === 'no_asistio'">{{ hora(s.inicio) }}</span>
                }
                @if (delDia(c.clave).length > 2) { <small>+{{ delDia(c.clave).length - 2 }} más</small> }
              </button>
            }
          </div>
        </div>

        <div class="det">
          <h4 class="d-tit">{{ selTxt() }}</h4>
          @for (s of selLista(); track s.id) {
            <article class="item">
              <div class="i-top">
                <b>{{ hora(s.inicio) }} a {{ hora(s.fin) }}</b>
                <span class="estado" [class.ok]="s.estado === 'realizada'" [class.azul]="s.estado === 'programada'" [class.bad]="s.estado === 'no_asistio'">{{ estadoTxt(s.estado) }}</span>
              </div>
              <span class="i-sub">{{ s.servicio }} · con {{ s.asesor }}</span>
              @if (s.estado === 'programada') {
                <div class="i-acc">
                  @if (s.enlace) { <a class="btn primary" [href]="s.enlace" target="_blank" rel="noopener"><app-icon name="video" [size]="15" /> Abrir sala</a> }
                  <a class="btn" [href]="urlGoogle(s)" target="_blank" rel="noopener">Agregar a Google Calendar</a>
                  <button type="button" class="btn" (click)="descargar([s], 'sesion.ics')">Apple / Outlook (.ics)</button>
                </div>
              }
            </article>
          } @empty {
            <div class="vacio"><app-icon name="calendar" [size]="22" /><p>No tienes sesiones este día.</p></div>
          }
        </div>
      </div>
    </section>
  `,
  styles: [`
    /* =====================================================
       Calendario de sesiones — misma paleta que Contrataciones (verde de marca)
       Tema claro / oscuro: lee data-theme del <html> que pone el shell
       ===================================================== */
    :host {
      --ink: #1b2438; --muted: #6b7589; --line: #e1e7ee; --line-2: #cdd5df;
      --surface: #ffffff; --soft: #f5f7fa; --chip: #ebeff4;
      --pri: #079a5b; --pri-h: #068650; --on-pri: #ffffff;
      --acc: #06b86a; --acc-ink: #04804a; --acc-soft: #e4f7ee;
      --ok: #0a9a5a; --ok-bg: #e3f6ec;
      --info: #2563eb; --info-bg: #e6eefe;
      --danger: #d1383a; --danger-bg: #fde8e7;
      --radius: 22px;

      display: block; color: var(--ink);
      font-family: 'DM Sans', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 14px; -webkit-font-smoothing: antialiased;
    }
    :host-context([data-theme='dark']) {
      --ink: #e8edf5; --muted: #95a2ba; --line: #2a3550; --line-2: #3a4870;
      --surface: #1b2438; --soft: #151e32; --chip: #243049;
      --pri: #06b86a; --pri-h: #05a35d; --on-pri: #ffffff;
      --acc: #06b86a; --acc-ink: #5fe3a8; --acc-soft: rgb(6 184 106 / .16);
      --ok: #4ade9a; --ok-bg: rgb(6 184 106 / .16);
      --info: #7aa7ff; --info-bg: rgb(37 99 235 / .2);
      --danger: #ff8c8e; --danger-bg: rgb(239 68 68 / .16);
    }
    * { box-sizing: border-box; }
    b { font-weight: 700; }
    button { font: inherit; }
    :focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }

    .mc { container-type: inline-size; padding: 16px; margin-bottom: 16px; background: var(--soft); border: 1px solid var(--line); border-radius: 20px; }

    /* ---------- Cabecera ---------- */
    .mc-cab { display: flex; justify-content: space-between; align-items: center; gap: 10px 14px; flex-wrap: wrap; margin-bottom: 14px; }
    .nav { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .tit { min-width: 150px; text-align: center; text-transform: capitalize; font-size: 1rem; letter-spacing: -.01em; }

    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 38px; padding: 0 16px; border: 1px solid var(--line-2); border-radius: 999px;
      background: var(--surface); color: var(--acc-ink); font-size: .82rem; font-weight: 600; text-decoration: none; cursor: pointer; transition: .15s; white-space: nowrap;
    }
    .btn.ico { width: 38px; padding: 0; }
    .btn:hover:not(:disabled) { background: var(--acc-soft); border-color: var(--acc); }
    .btn:disabled { opacity: .5; cursor: not-allowed; }
    .btn.primary { background: var(--pri); border-color: var(--pri); color: var(--on-pri); }
    .btn.primary:hover:not(:disabled) { background: var(--pri-h); border-color: var(--pri-h); }

    /* ---------- Cuerpo: mes + detalle ---------- */
    .mc-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
    .cal { min-width: 0; }
    .sem, .mes { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
    .sem { margin-bottom: 6px; }
    .sem span { text-align: center; font-size: .68rem; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); }

    .dia {
      display: flex; flex-direction: column; align-items: flex-start; gap: 3px; min-height: 78px; padding: 6px 7px; border: 1px solid var(--line); border-radius: 14px;
      background: var(--surface); color: inherit; text-align: left; cursor: pointer; overflow: hidden; transition: border-color .15s, background .15s;
    }
    .dia:hover { border-color: var(--acc); }
    .dia.fuera { opacity: .4; }
    .dia.sel { border-color: var(--acc); background: var(--acc-soft); box-shadow: 0 0 0 1px var(--acc) inset; }
    .n { font-size: .8rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .dia.hoy .n { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: var(--pri); color: var(--on-pri); }
    .pil { padding: 1px 8px; border-radius: 999px; background: var(--info-bg); color: var(--info); font-size: .68rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .pil.hecha { background: var(--ok-bg); color: var(--ok); }
    .pil.falta { background: var(--danger-bg); color: var(--danger); }
    .dia small { color: var(--muted); font-size: .66rem; font-weight: 600; }

    /* ---------- Detalle del día ---------- */
    .det { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding-top: 14px; border-top: 1px solid var(--line); }
    .d-tit { margin: 0; font-size: .76rem; font-weight: 700; text-transform: capitalize; letter-spacing: .04em; color: var(--muted); }
    .item { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; background: var(--surface); border: 1px solid var(--line); border-radius: 18px; }
    .i-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .i-top b { font-size: .92rem; font-variant-numeric: tabular-nums; }
    .i-sub { color: var(--muted); font-size: .84rem; line-height: 1.45; overflow-wrap: anywhere; }
    .i-acc { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
    .estado { padding: 4px 12px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: .7rem; font-weight: 700; white-space: nowrap; }
    .estado.ok { background: var(--ok-bg); color: var(--ok); }
    .estado.azul { background: var(--info-bg); color: var(--info); }
    .estado.bad { background: var(--danger-bg); color: var(--danger); }
    .vacio { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 22px 12px; color: var(--muted); text-align: center; background: var(--surface); border: 1px dashed var(--line-2); border-radius: 18px; }
    .vacio p { margin: 0; font-size: .86rem; }

    /* ---------- Responsive (según el ancho del propio calendario) ---------- */
    @container (min-width: 720px) {
      .mc-body { grid-template-columns: minmax(0, 1.7fr) minmax(250px, 1fr); gap: 18px; align-items: start; }
      .det { padding-top: 0; border-top: 0; padding-left: 18px; border-left: 1px solid var(--line); }
      .dia { min-height: 84px; }
    }
    @container (max-width: 520px) {
      .mc-cab { flex-direction: column; align-items: stretch; }
      .nav { justify-content: space-between; flex-wrap: nowrap; }
      .tit { flex: 1; min-width: 0; }
      .btn.dl { width: 100%; }
      .dia { min-height: 56px; padding: 5px; gap: 2px; border-radius: 12px; }
      .n { font-size: .74rem; }
      .dia.hoy .n { width: 22px; height: 22px; }
      /* Las horas pasan a puntos de color para que quepan en pantallas pequeñas */
      .pil { display: inline-block; width: 7px; height: 7px; padding: 0; font-size: 0; background: var(--info); }
      .pil.hecha { background: var(--ok); }
      .pil.falta { background: var(--danger); }
      .dia small { font-size: .6rem; }
      .i-acc .btn { flex: 1 1 100%; }
    }
    @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
  `],
})
export class MiCalendarioComponent {
  readonly sesiones = input<SesionAgenda[]>([]);
  readonly nombres = NOMBRES;
  readonly hoy = signal<string>(hoyISO());
  readonly mes = signal<string>(hoyISO().slice(0, 7));
  readonly sel = signal<string>(hoyISO());

  readonly titulo = computed<string>(() => {
    const [y, m] = this.mes().split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('es-PE', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  });

  /** Título del día elegido en el panel de detalle (solo interfaz). */
  readonly selTxt = computed<string>(() => {
    const [y, m, d] = this.sel().split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('es-PE', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
  });

  readonly celdas = computed(() => {
    const [y, m] = this.mes().split('-').map(Number);
    const desfase = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(Date.UTC(y, m - 1, 1 - desfase + i));
      return { clave: d.toISOString().slice(0, 10), num: d.getUTCDate(), fuera: d.getUTCMonth() !== m - 1 };
    });
  });

  readonly porDia = computed(() => {
    const mapa = new Map<string, SesionAgenda[]>();
    for (const s of this.sesiones()) { const k = diaDe(s.inicio); mapa.set(k, [...(mapa.get(k) ?? []), s]); }
    return mapa;
  });
  readonly selLista = computed<SesionAgenda[]>(() => this.porDia().get(this.sel()) ?? []);
  readonly proximas = computed<SesionAgenda[]>(() => this.sesiones().filter((s) => s.estado === 'programada' && new Date(s.fin).getTime() > Date.now()));

  delDia(clave: string): SesionAgenda[] { return this.porDia().get(clave) ?? []; }
  estadoTxt(e: string): string { return ESTADO[e] ?? e; }
  hora(iso: string): string { return new Date(iso).toLocaleTimeString('es-PE', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hour12: false }); }

  cambiar(n: number): void {
    const [y, m] = this.mes().split('-').map(Number);
    this.mes.set(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7));
  }
  irHoy(): void { this.mes.set(hoyISO().slice(0, 7)); this.sel.set(hoyISO()); this.hoy.set(hoyISO()); }

  /** Enlace para agregar la sesión a Google Calendar. */
  urlGoogle(s: SesionAgenda): string {
    const q = new URLSearchParams({
      action: 'TEMPLATE', text: `Sesión: ${s.servicio}`, dates: `${fechaIcs(s.inicio)}/${fechaIcs(s.fin)}`,
      details: `Asesor: ${s.asesor}${s.enlace ? `\nSala: ${s.enlace}` : ''}`, location: s.enlace,
    });
    return `https://calendar.google.com/calendar/render?${q.toString()}`;
  }

  /** Archivo .ics para Apple Calendar, Outlook y cualquier otro calendario. */
  descargar(lista: SesionAgenda[], nombre: string): void {
    const ahora = fechaIcs(new Date().toISOString());
    const eventos = lista.flatMap((s) => [
      'BEGIN:VEVENT', `UID:sesion-${s.id}@coti`, `DTSTAMP:${ahora}`, `DTSTART:${fechaIcs(s.inicio)}`, `DTEND:${fechaIcs(s.fin)}`,
      `SUMMARY:${escIcs(`Sesión: ${s.servicio}`)}`,
      `DESCRIPTION:${escIcs(`Asesor: ${s.asesor}${s.enlace ? `\nSala: ${s.enlace}` : ''}`)}`,
      ...(s.enlace ? [`URL:${s.enlace}`] : []), 'END:VEVENT',
    ]);
    const texto = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//COTI//Sesiones//ES', 'CALSCALE:GREGORIAN', ...eventos, 'END:VCALENDAR'].join('\r\n');
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    a.click();
    URL.revokeObjectURL(url);
  }
}