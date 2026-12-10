import { ChangeDetectionStrategy, Component, DestroyRef, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { TiempoRealService } from '../../core/tiempo-real.service';
import { IconComponent, IconName } from '../../shared/icon.component';
import { TipoLeccion } from './aprende-admin.service';
import { AprendeService, CursoAlumno, LeccionCarga, LeccionResumen, NIVELES, duracionTxt } from './aprende.service';
import { AvanceMedia, LeccionVisorComponent } from './leccion-visor.component';

const MODULO: Record<string, string> = {
  perucompras: 'Perú Compras', menor: 'Contratos Menores', mayor: 'Contratos Mayores',
};

@Component({
  selector: 'app-curso',
  imports: [RouterLink, IconComponent, LeccionVisorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (curso(); as c) {
      <header class="top">
        <a class="volver" [routerLink]="['/', modulo, 'capacitacion']"><app-icon name="arrow-left" [size]="16" /> Capacitación</a>
        <div class="t-tit"><small>{{ moduloNombre }}</small><h1>{{ c.titulo }}</h1></div>
        @if (c.acceso) {
          <div class="prog" [attr.aria-label]="'Progreso ' + pct() + '%'">
            <div class="p-barra"><span [style.width.%]="pct()"></span></div>
            <small>{{ c.hechas }} de {{ c.total }} lecciones · {{ pct() }}%</small>
          </div>
        }
      </header>

      <div class="cuerpo">
        <section class="vista">
          @if (!c.acceso) {
            <div class="bloqueado">
              <span class="b-ico"><app-icon name="lock" [size]="34" /></span>
              <h2>Este curso no está incluido en tu plan</h2>
              <p>Mejora tu plan para desbloquear las {{ c.total }} lecciones y empezar a aprender.</p>
              @if (auth.esTitular()) {
                <a class="btn primary" routerLink="/cuenta">Mejorar mi plan <app-icon name="arrow-up-right" [size]="16" /></a>
              } @else {
                <small>Pide al administrador de tu cuenta que mejore el plan.</small>
              }
            </div>
          } @else {
            @if (error()) { <p class="banner"><app-icon name="alert" [size]="18" /> {{ error() }}</p> }
            <app-leccion-visor [leccion]="leccion()" [inicio]="leccion()?.posicion_seg ?? 0"
                               (progreso)="alProgreso($event)" (terminado)="alTerminar()" />

            @if (actual(); as a) {
              <div class="barra-lec">
                <div class="b-tit">
                  <small>Lección {{ indice() + 1 }} de {{ lista().length }}</small>
                  <h2>{{ a.titulo }}</h2>
                </div>
                <div class="b-acc">
                  <button type="button" class="btn" [disabled]="indice() <= 0" (click)="ir(-1)"><app-icon name="arrow-left" [size]="16" /> Anterior</button>
                  <button type="button" class="btn" [class.hecho]="a.completada" (click)="alternar(a)">
                    <app-icon [name]="a.completada ? 'circle-check' : 'check'" [size]="16" />
                    {{ a.completada ? 'Completada' : 'Marcar como completada' }}
                  </button>
                  <button type="button" class="btn primary" [disabled]="indice() >= lista().length - 1" (click)="ir(1)">Siguiente <app-icon name="right" [size]="16" /></button>
                </div>
              </div>
            }
          }

          <article class="info">
            <h3>Acerca de este curso</h3>
            @if (c.subtitulo) { <p class="sub">{{ c.subtitulo }}</p> }
            <div class="datos">
              <span><app-icon name="video" [size]="15" /> {{ c.total }} lecciones</span>
              <span><app-icon name="clock" [size]="15" /> {{ dur(c.duracion_seg) }}</span>
              <span><app-icon name="layers" [size]="15" /> {{ nivelTxt(c.nivel) }}</span>
              @if (c.instructor) { <span><app-icon name="user" [size]="15" /> {{ c.instructor }}</span> }
            </div>
            @if (c.descripcion) { <p class="desc">{{ c.descripcion }}</p> }
          </article>
        </section>

        <aside class="temario" aria-label="Contenido del curso">
          <h3>Contenido del curso</h3>
          @for (s of c.secciones; track s.id; let si = $index) {
            <div class="sec">
              <button type="button" class="sec-cab" [attr.aria-expanded]="abierta(s.id)" (click)="alternarSeccion(s.id)">
                <span class="s-n">{{ si + 1 }}</span>
                <span class="s-t"><b>{{ s.titulo }}</b><small>{{ hechasDe(s.lecciones) }}/{{ s.lecciones.length }} completadas</small></span>
                <app-icon name="arrow-down" [size]="16" [class.giro]="abierta(s.id)" />
              </button>
              @if (abierta(s.id)) {
                <ul class="lecs">
                  @for (l of s.lecciones; track l.id) {
                    <li>
                      <button type="button" class="lec" [class.act]="l.id === lid()" [disabled]="!c.acceso" (click)="irA(l.id)">
                        <span class="chk" [class.ok]="l.completada">
                          @if (l.completada) { <app-icon name="check" [size]="13" /> }
                        </span>
                        <span class="l-t">
                          <b>{{ l.titulo }}</b>
                          <small><app-icon [name]="icono(l.tipo)" [size]="13" /> {{ dur(l.duracion_seg) }}</small>
                          @if (parcial(l) > 0 && parcial(l) < 100) { <span class="mini"><span [style.width.%]="parcial(l)"></span></span> }
                        </span>
                        @if (!c.acceso) { <app-icon name="lock" [size]="14" /> }
                      </button>
                    </li>
                  }
                </ul>
              }
            </div>
          }
        </aside>
      </div>
    } @else if (error()) {
      <p class="banner centro"><app-icon name="alert" [size]="18" /> {{ error() }}</p>
    } @else {
      <p class="cargando">Cargando curso…</p>
    }
  `,
  styles: [`
    /* =====================================================
       Curso — misma paleta que Contrataciones (verde de marca)
       Contenido del curso a la IZQUIERDA, video a la derecha
       Tema claro / oscuro: lee data-theme del <html> que pone el shell
       ===================================================== */
    :host {
      --ink: #1b2438; --muted: #6b7589; --line: #e1e7ee; --line-2: #cdd5df;
      --bg: #f3f6f9; --surface: #ffffff; --soft: #f5f7fa; --chip: #ebeff4;
      --pri: #079a5b; --pri-h: #068650; --on-pri: #ffffff;
      --acc: #06b86a; --acc-ink: #04804a; --acc-soft: #e4f7ee;
      --ok: #0a9a5a; --ok-bg: #e3f6ec;
      --warn: #b45f06; --warn-bg: #fff1d6;
      --danger: #d1383a; --danger-bg: #fde8e7;
      --ring: rgb(6 184 106 / .22);
      --radius: 22px;
      --shadow: 0 1px 2px rgb(27 36 56 / .05);

      display: block; min-height: 100%; color: var(--ink); background: var(--bg);
      font-family: 'DM Sans', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 14px;
      -webkit-font-smoothing: antialiased; transition: background-color .2s, color .2s;
    }
    :host-context([data-theme='dark']) {
      --ink: #e8edf5; --muted: #95a2ba; --line: #2a3550; --line-2: #3a4870;
      --bg: #0d1524; --surface: #1b2438; --soft: #151e32; --chip: #243049;
      --pri: #06b86a; --pri-h: #05a35d; --on-pri: #ffffff;
      --acc: #06b86a; --acc-ink: #5fe3a8; --acc-soft: rgb(6 184 106 / .16);
      --ok: #4ade9a; --ok-bg: rgb(6 184 106 / .16);
      --warn: #f5b04d; --warn-bg: rgb(245 165 36 / .16);
      --danger: #ff8c8e; --danger-bg: rgb(239 68 68 / .16);
      --ring: rgb(6 184 106 / .3);
      --shadow: 0 1px 2px rgb(0 0 0 / .3);
    }
    * { box-sizing: border-box; }
    b { font-weight: 700; }
    :focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }

    /* ---------- Barra superior ---------- */
    .top {
      display: flex; align-items: center; gap: 12px 20px; flex-wrap: wrap;
      padding: 12px clamp(12px, 1.8vw, 28px); background: var(--surface); border-bottom: 1px solid var(--line);
    }
    .volver {
      display: inline-flex; align-items: center; gap: 8px; height: 38px; padding: 0 16px; border: 1px solid var(--line-2); border-radius: 999px;
      background: var(--surface); color: var(--acc-ink); font-size: .84rem; font-weight: 600; text-decoration: none; transition: .15s;
    }
    .volver:hover { background: var(--acc-soft); border-color: var(--acc); }
    .t-tit { flex: 1; min-width: 200px; }
    .t-tit small { color: var(--acc-ink); font-size: .7rem; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
    .t-tit h1 { margin: 2px 0 0; font-size: 1.1rem; font-weight: 700; letter-spacing: -.01em; line-height: 1.25; }
    .prog { display: flex; flex-direction: column; gap: 6px; min-width: 230px; padding: 8px 16px; background: var(--soft); border: 1px solid var(--line); border-radius: 16px; }
    .prog small { color: var(--muted); font-size: .76rem; font-weight: 600; }
    .p-barra { height: 6px; border-radius: 999px; background: var(--line); overflow: hidden; }
    .p-barra span { display: block; height: 100%; border-radius: 999px; background: var(--acc); transition: width .6s linear; }

    /* ---------- Distribución: temario a la izquierda ---------- */
    .cuerpo {
      display: grid; grid-template-columns: clamp(290px, 26vw, 370px) minmax(0, 1fr); grid-template-areas: 'temario vista';
      gap: 20px; align-items: start; width: 100%; max-width: 1800px; margin: 0 auto; padding: clamp(12px, 1.8vw, 24px);
    }
    .vista { grid-area: vista; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
    .temario { grid-area: temario; }

    .banner { display: flex; align-items: center; gap: 10px; margin: 0; padding: 12px 16px; border-radius: 16px; color: var(--danger); background: var(--danger-bg); font-size: .88rem; font-weight: 600; }
    .banner.centro { max-width: 640px; margin: 40px auto; }

    /* Barra de la lección */
    .barra-lec {
      display: flex; justify-content: space-between; align-items: center; gap: 12px 16px; flex-wrap: wrap;
      padding: 14px 18px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow);
    }
    .b-tit { min-width: 0; flex: 1 1 260px; }
    .b-tit small { color: var(--acc-ink); font-size: .72rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
    .b-tit h2 { margin: 2px 0 0; font-size: 1.15rem; font-weight: 700; letter-spacing: -.01em; line-height: 1.3; overflow-wrap: anywhere; }
    .b-acc { display: flex; gap: 8px; flex-wrap: wrap; }

    /* Botones */
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 40px; padding: 0 18px;
      border: 1px solid var(--line-2); border-radius: 999px; background: var(--surface); color: var(--acc-ink);
      font: inherit; font-size: .84rem; font-weight: 600; text-decoration: none; cursor: pointer; transition: .15s;
    }
    .btn:hover:not(:disabled) { background: var(--acc-soft); border-color: var(--acc); }
    .btn:disabled { opacity: .45; cursor: not-allowed; }
    .btn.primary { background: var(--pri); border-color: var(--pri); color: var(--on-pri); }
    .btn.primary:hover:not(:disabled) { background: var(--pri-h); border-color: var(--pri-h); }
    .btn.hecho { background: var(--ok-bg); border-color: color-mix(in srgb, var(--ok) 40%, var(--line)); color: var(--ok); }

    /* Acerca del curso */
    .info { padding: 18px 22px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); }
    .info h3 { margin: 0 0 6px; font-size: 1rem; font-weight: 700; }
    .info .sub { margin: 0 0 12px; color: var(--muted); line-height: 1.5; }
    .datos { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; font-size: .8rem; }
    .datos span { display: inline-flex; align-items: center; gap: 7px; padding: 5px 13px; border-radius: 999px; background: var(--soft); border: 1px solid var(--line); font-weight: 600; }
    .datos app-icon { color: var(--acc); }
    .desc { margin: 0; color: var(--ink); opacity: .85; line-height: 1.7; white-space: pre-line; }

    /* Curso bloqueado */
    .bloqueado { display: grid; justify-items: center; gap: 10px; padding: 60px 24px; text-align: center; background: var(--surface); border: 1px dashed var(--line-2); border-radius: var(--radius); }
    .b-ico { display: grid; place-items: center; width: 72px; height: 72px; border-radius: 50%; color: var(--acc); background: var(--acc-soft); }
    .bloqueado h2 { margin: 8px 0 0; font-size: 1.25rem; font-weight: 700; }
    .bloqueado p { margin: 0 0 8px; color: var(--muted); }
    .bloqueado small { color: var(--muted); }

    /* ---------- Contenido del curso (columna izquierda) ---------- */
    .temario {
      position: sticky; top: 76px; max-height: calc(100vh - 92px); max-height: calc(100dvh - 92px); overflow-y: auto; scrollbar-width: thin;
      padding: 8px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow);
    }
    .temario > h3 { margin: 8px 12px 8px; font-size: .95rem; font-weight: 700; }
    .sec + .sec { border-top: 1px solid var(--line); }
    .sec-cab {
      display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 10px; border: 0; border-radius: 14px; background: none;
      color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background .15s;
    }
    .sec-cab:hover { background: var(--soft); }
    .s-n { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 10px; font-size: .76rem; font-weight: 700; color: var(--acc-ink); background: var(--acc-soft); flex: none; }
    .s-t { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .s-t b { font-size: .88rem; line-height: 1.3; overflow-wrap: anywhere; }
    .s-t small { color: var(--muted); font-size: .72rem; font-weight: 500; }
    .sec-cab app-icon { display: inline-flex; color: var(--muted); transition: transform .25s; }
    .giro { transform: rotate(180deg); }
    .lecs { list-style: none; margin: 0 0 6px; padding: 0; display: flex; flex-direction: column; gap: 2px; }
    .lec {
      display: flex; align-items: center; gap: 12px; width: 100%; padding: 9px 10px; border: 0; border-radius: 14px; background: none;
      color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background .15s;
    }
    .lec:hover:not(:disabled) { background: var(--soft); }
    .lec:disabled { cursor: default; opacity: .6; }
    .lec.act { background: var(--acc-soft); box-shadow: inset 3px 0 0 var(--acc); }
    .chk { display: grid; place-items: center; width: 20px; height: 20px; border: 1.5px solid var(--line-2); border-radius: 50%; flex: none; color: var(--on-pri); background: var(--surface); }
    .chk.ok { border-color: var(--acc); background: var(--acc); }
    .lec.act .chk:not(.ok) { border-color: var(--acc); }
    .l-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .l-t b { font-size: .84rem; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
    .lec.act .l-t b { color: var(--acc-ink); }
    .l-t small { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-size: .72rem; }
    .mini { display: block; height: 3px; margin-top: 4px; border-radius: 999px; background: var(--line); overflow: hidden; }
    .mini span { display: block; height: 100%; background: var(--acc); transition: width .6s linear; }
    .lec > app-icon { color: var(--muted); }

    .cargando { padding: 80px 0; text-align: center; color: var(--muted); }

    /* ---------- Responsive ---------- */
    @media (max-width: 1100px) {
      .cuerpo { grid-template-columns: 1fr; grid-template-areas: 'vista' 'temario'; gap: 14px; }
      .temario { position: static; max-height: none; }
    }
    @media (max-width: 640px) {
      .top { gap: 10px; }
      .prog { flex: 1 1 100%; }
      .barra-lec { padding: 12px 14px; }
      .b-acc { width: 100%; }
      .b-acc .btn { flex: 1 1 auto; padding: 0 12px; }
      .info { padding: 16px; }
    }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
  `],
})
export class CursoPage implements OnInit, OnDestroy {
  private readonly route: ActivatedRoute = inject(ActivatedRoute);
  private readonly router: Router = inject(Router);
  private readonly api: AprendeService = inject(AprendeService);
  private readonly rt: TiempoRealService = inject(TiempoRealService);
  private readonly destroyRef: DestroyRef = inject(DestroyRef);
  readonly auth: AuthService = inject(AuthService);

  readonly modulo: string = (this.route.snapshot.data['modulo'] as string | undefined) ?? 'perucompras';
  readonly moduloNombre: string = MODULO[this.modulo] ?? '';
  private readonly cid: number = Number(this.route.snapshot.paramMap.get('curso'));

  readonly curso = signal<CursoAlumno | null>(null);
  readonly leccion = signal<LeccionCarga | null>(null);
  readonly lid = signal<number | null>(null);
  readonly error = signal<string>('');
  readonly cerradas = signal<Set<number>>(new Set<number>());
  /** Segundo actual de la lección que se está reproduciendo (para el porcentaje en vivo). */
  readonly posVivo = signal<number>(0);
  private ultimoEnvio = 0;

  readonly lista = computed<LeccionResumen[]>(() => (this.curso()?.secciones ?? []).flatMap((s) => s.lecciones));
  readonly indice = computed<number>(() => this.lista().findIndex((l) => l.id === this.lid()));
  readonly actual = computed<LeccionResumen | null>(() => this.lista()[this.indice()] ?? null);

  /** Porcentaje por tiempo visto: se mueve mientras se reproduce. */
  readonly pct = computed<number>(() => {
    const c = this.curso();
    if (!c) return 0;
    if (c.duracion_seg <= 0) return c.total ? Math.round((c.hechas / c.total) * 100) : 0;
    const id = this.lid();
    const vivo = this.posVivo();
    const visto = this.lista().reduce((n, l) => {
      if (l.completada) return n + l.duracion_seg;
      const pos = l.id === id ? Math.max(l.posicion_seg, vivo) : l.posicion_seg;
      return n + Math.min(pos, l.duracion_seg);
    }, 0);
    return Math.min(100, Math.round((visto / c.duracion_seg) * 100));
  });

  ngOnInit(): void {
    this.cargarCurso(true);
    // Tiempo real: si el superadmin cambia el curso o tu acceso, se actualiza solo
    this.rt.cambios('cursos', 'acceso').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.cargarCurso(false));
  }

  ngOnDestroy(): void {
    this.guardarPendiente();
  }

  private cargarCurso(primera: boolean): void {
    this.api.curso(this.cid).subscribe({
      next: (c) => {
        this.curso.set(c);
        this.error.set('');
        if (!primera || !c.acceso) return;
        const pedida = Number(this.route.snapshot.queryParamMap.get('l'));
        const todas = c.secciones.flatMap((s) => s.lecciones);
        const inicial = todas.find((l) => l.id === pedida)?.id ?? c.ultima ?? c.siguiente ?? todas[0]?.id ?? null;
        if (inicial !== null) this.irA(inicial);
      },
      error: (e: HttpErrorResponse) => this.error.set(this.msg(e)),
    });
  }

  dur(seg: number): string { return duracionTxt(seg); }
  nivelTxt(n: string): string { return NIVELES[n] ?? n; }
  icono(t: TipoLeccion): IconName {
    return ({ video: 'video', audio: 'headphones', documento: 'file', imagen: 'image', texto: 'align-left' } as const)[t];
  }
  hechasDe(ls: LeccionResumen[]): number { return ls.filter((l) => l.completada).length; }
  abierta(id: number): boolean { return !this.cerradas().has(id); }

  /** Porcentaje de una lección (en vivo para la que se está viendo). */
  parcial(l: LeccionResumen): number {
    if (l.completada) return 100;
    if (!l.duracion_seg) return 0;
    const pos = l.id === this.lid() ? Math.max(l.posicion_seg, this.posVivo()) : l.posicion_seg;
    return Math.min(99, Math.round((Math.min(pos, l.duracion_seg) / l.duracion_seg) * 100));
  }

  alternarSeccion(id: number): void {
    this.cerradas.update((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  irA(id: number): void {
    this.guardarPendiente();
    this.lid.set(id);
    this.leccion.set(null);
    this.posVivo.set(0);
    this.error.set('');
    this.api.leccion(id).subscribe({
      next: (l) => { if (this.lid() === id) this.leccion.set(l); },
      error: (e: HttpErrorResponse) => this.error.set(this.msg(e)),
    });
    this.router.navigate([], { relativeTo: this.route, queryParams: { l: id }, replaceUrl: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  ir(delta: number): void {
    const l = this.lista()[this.indice() + delta];
    if (l) this.irA(l.id);
  }

  alternar(l: LeccionResumen): void { this.marcar(l.id, !l.completada); }

  /** Al terminar un video o audio, la lección se marca sola como completada. */
  alTerminar(): void {
    const a = this.actual();
    if (a && !a.completada) this.marcar(a.id, true);
  }

  /** Avance de un video o audio: mueve el porcentaje y lo guarda cada 10 segundos. */
  alProgreso(p: AvanceMedia): void {
    const id = this.lid();
    if (id === null) return;
    this.posVivo.set(p.actual);
    const ahora = Date.now();
    if (p.forzar || ahora - this.ultimoEnvio > 10_000) {
      this.ultimoEnvio = ahora;
      this.guardar(id, p.actual, p.total);
    }
  }

  private guardarPendiente(): void {
    const id = this.lid();
    if (id !== null && this.posVivo() > 0) this.guardar(id, this.posVivo(), this.leccion()?.duracion_seg ?? 0);
  }

  private guardar(id: number, actual: number, total: number): void {
    this.api.progreso(id, actual, total).subscribe({
      next: (r) => this.curso.update((c) => c && ({
        ...c, hechas: r.hechas, total: r.total,
        secciones: c.secciones.map((s) => ({
          ...s,
          lecciones: s.lecciones.map((l) => (l.id === id
            ? { ...l, posicion_seg: Math.max(l.posicion_seg, actual), completada: l.completada || r.completada }
            : l)),
        })),
      })),
      error: () => undefined,
    });
  }

  private marcar(id: number, valor: boolean): void {
    this.api.completar(id, valor).subscribe({
      next: (r) => this.curso.update((c) => c && ({
        ...c, hechas: r.hechas, total: r.total,
        secciones: c.secciones.map((s) => ({
          ...s, lecciones: s.lecciones.map((l) => (l.id === id ? { ...l, completada: valor } : l)),
        })),
      })),
      error: (e: HttpErrorResponse) => this.error.set(this.msg(e)),
    });
  }

  private msg(e: HttpErrorResponse): string {
    const d = e.error?.detail;
    return typeof d === 'string' ? d : 'No se pudo conectar con el servidor';
  }
}