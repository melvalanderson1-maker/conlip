import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TiempoRealService } from '../../core/tiempo-real.service';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { IconComponent } from '../../shared/icon.component';
import { AprendeService, CursoLista, NIVELES, duracionTxt, portadaUrl } from './aprende.service';

type Estado = 'todos' | 'progreso' | 'completados' | 'nuevos';
type Situacion = 'bloqueado' | 'completado' | 'progreso' | 'nuevo';

const MODULO: Record<string, string> = {
  perucompras: 'Perú Compras', menor: 'Contratos Menores', mayor: 'Contratos Mayores',
};

@Component({
  selector: 'app-catalogo-cursos',
  imports: [RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <header class="hero">
        <div class="h-txt">
          <span class="eyebrow">Capacitación</span>
          <h1>Cursos de {{ nombreModulo }}</h1>
          <p>Aprende paso a paso con videos y material de apoyo. Tu avance se guarda automáticamente.</p>
          <div class="stats">
            <span><app-icon name="book-open" [size]="16" /> {{ habilitados() }} {{ habilitados() === 1 ? 'curso habilitado' : 'cursos habilitados' }}</span>
            <span><app-icon name="circle-check" [size]="16" /> {{ completados() }} completados</span>
          </div>
        </div>
        <label class="buscar">
          <app-icon name="search" [size]="18" />
          <input placeholder="Buscar un curso" aria-label="Buscar un curso" [value]="q()" (input)="q.set($any($event.target).value)" />
        </label>
      </header>

      @if (!cargado()) {
        <div class="grid"><div class="sk"></div><div class="sk"></div><div class="sk"></div></div>
      } @else if (!todos().length) {
        <div class="vacio">
          <app-icon name="graduation-cap" [size]="40" />
          <h3>Aún no hay cursos en este módulo</h3>
          <p>Cuando se publiquen, aparecerán aquí.</p>
        </div>
      } @else {
        @if (continuar().length) {
          <section class="bloque">
            <h2>Continuar aprendiendo</h2>
            <div class="cont">
              @for (c of continuar(); track c.id) {
                <a class="seguir" [routerLink]="['/', modulo, 'capacitacion', c.id]">
                  <div class="mini" [attr.data-m]="c.modulo ?? 'general'">
                    @if (c.portada) { <img [src]="portada(c.id)" alt="" loading="lazy" /> }
                    <span class="mini-play"><app-icon name="play" [size]="30" /></span>
                  </div>
                  <div class="s-info">
                    <b>{{ c.titulo }}</b>
                    <div class="barra"><span [style.width.%]="pct(c)"></span></div>
                    <small>{{ c.hechas }} de {{ c.total }} lecciones · {{ pct(c) }}%</small>
                  </div>
                </a>
              }
            </div>
          </section>
        }

        <section class="bloque">
          <div class="filtros">
            <div class="chips" role="tablist" aria-label="Filtrar por estado">
              @for (f of filtros; track f.id) {
                <button type="button" class="chip" [class.on]="estado() === f.id" (click)="estado.set(f.id)">{{ f.label }}</button>
              }
            </div>
            <select aria-label="Nivel" (change)="nivel.set($any($event.target).value)">
              <option value="" [selected]="nivel() === ''">Todos los niveles</option>
              <option value="basico" [selected]="nivel() === 'basico'">Básico</option>
              <option value="intermedio" [selected]="nivel() === 'intermedio'">Intermedio</option>
              <option value="avanzado" [selected]="nivel() === 'avanzado'">Avanzado</option>
            </select>
          </div>

          <div class="grid">
            @for (c of filtrados(); track c.id) {
              @let s = situacion(c);
              <a class="curso" [class.bloq]="s === 'bloqueado'" [routerLink]="['/', modulo, 'capacitacion', c.id]">
                <div class="thumb" [attr.data-m]="c.modulo ?? 'general'">
                  @if (c.portada) { <img [src]="portada(c.id)" alt="" loading="lazy" /> }
                  <span class="t-ico"><app-icon name="graduation-cap" [size]="34" /></span>
                  @if (s === 'bloqueado') { <span class="candado"><app-icon name="lock" [size]="18" /> No incluido en tu plan</span> }
                  @if (s === 'completado') { <span class="hecho"><app-icon name="check" [size]="14" /> Completado</span> }
                </div>
                <div class="c-body">
                  <span class="nivel">{{ nivelTxt(c.nivel) }}</span>
                  <h3>{{ c.titulo }}</h3>
                  @if (c.subtitulo) { <p>{{ c.subtitulo }}</p> }
                  @if (c.instructor) { <small class="inst">{{ c.instructor }}</small> }
                  <div class="meta">
                    <span><app-icon name="video" [size]="14" /> {{ c.total }} lecciones</span>
                    <span><app-icon name="clock" [size]="14" /> {{ dur(c.duracion_seg) }}</span>
                  </div>
                  @if (s === 'progreso' || s === 'completado') {
                    <div class="barra"><span [style.width.%]="pct(c)"></span></div>
                    <small class="pc">{{ pct(c) }}% completado</small>
                  }
                  <span class="cta" [class.alt]="s === 'bloqueado'">
                    {{ s === 'bloqueado' ? 'Ver temario' : s === 'completado' ? 'Repasar' : s === 'progreso' ? 'Continuar' : 'Comenzar' }}
                    <app-icon name="right" [size]="15" />
                  </span>
                </div>
              </a>
            } @empty {
              <p class="sin">No encontramos cursos con esos filtros.</p>
            }
          </div>

          @if (bloqueados() > 0) {
            <aside class="mejora">
              <span class="m-ico"><app-icon name="lock" [size]="22" /></span>
              <div>
                <b>{{ bloqueados() }} {{ bloqueados() === 1 ? 'curso no está incluido' : 'cursos no están incluidos' }} en tu plan</b>
                <p>Mejora tu plan para desbloquearlos y seguir aprendiendo.</p>
              </div>
              @if (auth.esTitular()) {
                <a class="btn" routerLink="/cuenta">Mejorar mi plan <app-icon name="arrow-up-right" [size]="16" /></a>
              } @else {
                <small>Pide a tu administrador que mejore el plan.</small>
              }
            </aside>
          }
        </section>
      }
    </div>
  `,
  styles: [`
    /* =====================================================
       Capacitación — misma paleta que Contrataciones (verde de marca)
       Tema claro / oscuro: lee data-theme del <html> que pone el shell
       ===================================================== */
    :host {
      --ink: #1b2438; --muted: #6b7589; --line: #e1e7ee; --line-2: #cdd5df;
      --bg: #f3f6f9; --surface: #ffffff; --soft: #f5f7fa; --field: #ffffff; --chip: #ebeff4;
      --pri: #079a5b; --pri-h: #068650; --on-pri: #ffffff;
      --acc: #06b86a; --acc-ink: #04804a; --acc-soft: #e4f7ee;
      --ok: #0a9a5a; --ok-bg: #e3f6ec;
      --info: #2563eb; --info-bg: #e6eefe;
      --vio: #6d3fe0; --vio-bg: #eee8fd;
      --warn: #b45f06; --warn-bg: #fff1d6;
      --danger: #d1383a; --danger-bg: #fde8e7;
      --ring: rgb(6 184 106 / .22);
      --sk-a: #e8edf2; --sk-b: #f6f8fa;
      --radius: 22px;
      --shadow: 0 1px 2px rgb(27 36 56 / .05);
      --shadow-h: 0 16px 32px -18px rgb(27 36 56 / .35);

      display: block; min-height: 100%; color: var(--ink); background: var(--bg);
      font-family: 'DM Sans', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 14px;
      -webkit-font-smoothing: antialiased; transition: background-color .2s, color .2s;
    }
    :host-context([data-theme='dark']) {
      --ink: #e8edf5; --muted: #95a2ba; --line: #2a3550; --line-2: #3a4870;
      --bg: #0d1524; --surface: #1b2438; --soft: #151e32; --field: #131b2e; --chip: #243049;
      --pri: #06b86a; --pri-h: #05a35d; --on-pri: #ffffff;
      --acc: #06b86a; --acc-ink: #5fe3a8; --acc-soft: rgb(6 184 106 / .16);
      --ok: #4ade9a; --ok-bg: rgb(6 184 106 / .16);
      --info: #7aa7ff; --info-bg: rgb(37 99 235 / .2);
      --vio: #b39bff; --vio-bg: rgb(109 63 224 / .24);
      --warn: #f5b04d; --warn-bg: rgb(245 165 36 / .16);
      --danger: #ff8c8e; --danger-bg: rgb(239 68 68 / .16);
      --ring: rgb(6 184 106 / .3);
      --sk-a: #1f2a42; --sk-b: #28355a;
      --shadow: 0 1px 2px rgb(0 0 0 / .3);
      --shadow-h: 0 18px 36px -16px rgb(0 0 0 / .75);
    }
    * { box-sizing: border-box; }
    b { font-weight: 700; }
    :focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
    .wrap { width: 100%; max-width: 1280px; margin: 0 auto; padding: clamp(12px, 1.8vw, 28px) clamp(12px, 1.8vw, 28px) 80px; }

    /* ---------- Cabecera ---------- */
    .hero {
      position: relative; overflow: hidden; display: flex; justify-content: space-between; align-items: flex-end; gap: 24px; flex-wrap: wrap;
      padding: 28px 30px 28px 34px; margin-bottom: 26px;
      background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow);
    }
    .hero::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 5px; background: linear-gradient(180deg, var(--acc), var(--pri)); }
    .eyebrow { font-size: .72rem; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: var(--acc-ink); }
    h1 { margin: 8px 0 8px; font-size: clamp(1.5rem, 2.6vw, 2rem); font-weight: 700; letter-spacing: -.02em; line-height: 1.15; color: var(--ink); }
    .h-txt p { margin: 0 0 16px; max-width: 540px; color: var(--muted); line-height: 1.6; }
    .stats { display: flex; gap: 8px; flex-wrap: wrap; font-size: .82rem; }
    .stats span { display: inline-flex; align-items: center; gap: 8px; padding: 6px 14px; border-radius: 999px; background: var(--soft); border: 1px solid var(--line); color: var(--ink); font-weight: 600; }
    .stats app-icon { color: var(--acc); }
    .buscar {
      display: flex; align-items: center; gap: 10px; min-width: 280px; height: 44px; padding: 0 18px; color: var(--muted);
      background: var(--field); border: 1px solid var(--line-2); border-radius: 999px; transition: .15s;
    }
    .buscar:focus-within { border-color: var(--acc); box-shadow: 0 0 0 3px var(--ring); color: var(--ink); }
    .buscar input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; color: var(--ink); font: inherit; }
    .buscar input::placeholder { color: var(--muted); }

    /* ---------- Secciones ---------- */
    .bloque { margin-bottom: 34px; }
    .bloque h2 { margin: 0 0 14px; font-size: 1.1rem; font-weight: 700; letter-spacing: -.01em; }

    /* Continuar aprendiendo */
    .cont { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 14px; }
    .seguir {
      display: flex; gap: 14px; padding: 10px; color: inherit; text-decoration: none; background: var(--surface);
      border: 1px solid var(--line); border-radius: 20px; box-shadow: var(--shadow); transition: transform .2s, box-shadow .2s, border-color .2s;
    }
    .seguir:hover { transform: translateY(-2px); border-color: var(--line-2); box-shadow: var(--shadow-h); }
    .mini { position: relative; display: grid; place-items: center; width: 120px; aspect-ratio: 16 / 10; border-radius: 14px; overflow: hidden; flex: none; color: #fff; --c: var(--muted); background: linear-gradient(135deg, color-mix(in srgb, var(--c) 78%, #0b1220), var(--c)); }
    .mini img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .mini-play { position: relative; opacity: .95; }
    .s-info { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 8px; padding-right: 4px; }
    .s-info b { font-size: .92rem; line-height: 1.3; }
    .s-info small { color: var(--muted); }

    /* Filtros */
    .filtros { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
    .chips { display: inline-flex; padding: 3px; gap: 2px; background: var(--soft); border: 1px solid var(--line); border-radius: 999px; max-width: 100%; overflow-x: auto; scrollbar-width: none; }
    .chips::-webkit-scrollbar { display: none; }
    .chip { height: 30px; padding: 0 16px; border: 0; border-radius: 999px; background: transparent; color: var(--muted); font: inherit; font-size: .8rem; font-weight: 600; white-space: nowrap; cursor: pointer; transition: .15s; }
    .chip:hover { color: var(--ink); }
    .chip.on { background: var(--pri); color: var(--on-pri); }
    select { height: 40px; padding: 0 16px; border: 1px solid var(--line-2); border-radius: 999px; background: var(--surface); font: inherit; font-size: .84rem; font-weight: 600; color: var(--ink); cursor: pointer; transition: .15s; }
    select:hover { border-color: var(--acc); }
    select:focus-visible { border-color: var(--acc); box-shadow: 0 0 0 3px var(--ring); outline: 0; }

    /* ---------- Tarjetas de curso ---------- */
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; }
    .curso {
      display: flex; flex-direction: column; padding: 10px; color: inherit; text-decoration: none; background: var(--surface);
      border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); transition: transform .2s, box-shadow .2s, border-color .2s;
    }
    .curso:hover, .curso:focus-visible { transform: translateY(-3px); border-color: var(--line-2); box-shadow: var(--shadow-h); }
    .thumb {
      position: relative; display: grid; place-items: center; aspect-ratio: 16 / 9; border-radius: 15px; overflow: hidden; color: rgb(255 255 255 / .92);
      --c: var(--muted); background: linear-gradient(135deg, color-mix(in srgb, var(--c) 78%, #0b1220), var(--c));
    }
    .thumb[data-m='perucompras'], .mini[data-m='perucompras'] { --c: var(--info); }
    .thumb[data-m='menor'], .mini[data-m='menor'] { --c: var(--acc); }
    .thumb[data-m='mayor'], .mini[data-m='mayor'] { --c: var(--vio); }
    .thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform .5s; }
    .curso:hover .thumb img { transform: scale(1.04); }
    .t-ico { position: relative; opacity: .85; }
    .thumb:has(img) .t-ico { display: none; }
    .candado, .hecho { position: absolute; left: 10px; bottom: 10px; z-index: 1; display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; font-size: .72rem; font-weight: 700; }
    .candado { color: #fff; background: rgb(13 21 36 / .82); backdrop-filter: blur(6px); }
    .hecho { color: var(--ok); background: var(--ok-bg); }
    .curso.bloq .thumb::after { content: ''; position: absolute; inset: 0; background: rgb(13 21 36 / .35); }

    .c-body { display: flex; flex-direction: column; gap: 8px; flex: 1; padding: 14px 6px 6px; }
    .nivel { width: fit-content; padding: 3px 11px; border-radius: 999px; font-size: .7rem; font-weight: 700; color: var(--acc-ink); background: var(--acc-soft); }
    .c-body h3 { margin: 0; font-size: .98rem; font-weight: 700; line-height: 1.35; letter-spacing: -.01em; }
    .c-body p { margin: 0; color: var(--muted); font-size: .85rem; line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .inst { color: var(--muted); }
    .meta { display: flex; gap: 16px; margin-top: 2px; color: var(--muted); font-size: .8rem; }
    .meta span { display: inline-flex; align-items: center; gap: 6px; }
    .barra { height: 6px; border-radius: 999px; background: var(--line); overflow: hidden; }
    .barra span { display: block; height: 100%; border-radius: 999px; background: var(--acc); transition: width .4s ease; }
    .pc { color: var(--muted); font-weight: 600; }
    .cta {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 38px; margin-top: auto; padding: 0 16px;
      border-radius: 999px; border: 1px solid var(--pri); background: var(--pri); color: var(--on-pri); font-size: .84rem; font-weight: 600; transition: .15s;
    }
    .curso:hover .cta { background: var(--pri-h); border-color: var(--pri-h); }
    .cta.alt { background: var(--surface); color: var(--acc-ink); border-color: var(--line-2); }
    .curso:hover .cta.alt { background: var(--acc-soft); border-color: var(--acc); }

    /* Mejora de plan */
    .mejora {
      display: flex; align-items: center; gap: 16px; flex-wrap: wrap; margin-top: 26px; padding: 18px 22px;
      background: var(--acc-soft); border: 1px solid color-mix(in srgb, var(--acc) 35%, var(--line)); border-radius: var(--radius);
    }
    .m-ico { display: grid; place-items: center; width: 46px; height: 46px; border-radius: 50%; color: var(--acc); background: var(--surface); flex: none; box-shadow: 0 1px 3px rgb(0 0 0 / .1); }
    .mejora div { flex: 1; min-width: 220px; }
    .mejora b { display: block; margin-bottom: 2px; }
    .mejora p { margin: 0; color: var(--muted); font-size: .88rem; }
    .mejora small { color: var(--muted); }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 40px; padding: 0 20px; border-radius: 999px;
      border: 1px solid var(--pri); background: var(--pri); color: var(--on-pri); font-weight: 600; font-size: .86rem; text-decoration: none; transition: .15s;
    }
    .btn:hover { background: var(--pri-h); border-color: var(--pri-h); }

    /* Estados */
    .vacio { display: grid; justify-items: center; gap: 8px; padding: 64px 20px; color: var(--muted); text-align: center; background: var(--surface); border: 1px dashed var(--line-2); border-radius: var(--radius); }
    .vacio h3 { margin: 6px 0 0; color: var(--ink); }
    .vacio p { margin: 0; }
    .sin { grid-column: 1 / -1; padding: 40px 0; text-align: center; color: var(--muted); }
    .sk { height: 320px; border-radius: var(--radius); background: linear-gradient(100deg, var(--sk-a) 30%, var(--sk-b) 50%, var(--sk-a) 70%) 0 0 / 200% 100%; animation: sh 1.4s infinite; }
    @keyframes sh { to { background-position: -200% 0; } }

    @media (max-width: 640px) {
      .hero { padding: 22px 18px 22px 22px; }
      .buscar { min-width: 0; width: 100%; }
      .grid, .cont { grid-template-columns: 1fr; }
    }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
  `],
})
export class CatalogoCursosPage implements OnInit {
  private readonly route: ActivatedRoute = inject(ActivatedRoute);
  private readonly api: AprendeService = inject(AprendeService);
  readonly auth: AuthService = inject(AuthService);
  private readonly rt: TiempoRealService = inject(TiempoRealService);
  private readonly destroyRef: DestroyRef = inject(DestroyRef);

  readonly modulo: string = (this.route.snapshot.data['modulo'] as string | undefined) ?? 'perucompras';
  readonly nombreModulo: string = MODULO[this.modulo] ?? 'tu módulo';
  readonly filtros: { id: Estado; label: string }[] = [
    { id: 'todos', label: 'Todos' }, { id: 'progreso', label: 'En progreso' },
    { id: 'nuevos', label: 'Sin empezar' }, { id: 'completados', label: 'Completados' },
  ];

  readonly todos = signal<CursoLista[]>([]);
  readonly cargado = signal<boolean>(false);
  readonly q = signal<string>('');
  readonly estado = signal<Estado>('todos');
  readonly nivel = signal<string>('');

  readonly habilitados = computed<number>(() => this.todos().filter((c) => c.acceso).length);
  readonly bloqueados = computed<number>(() => this.todos().filter((c) => !c.acceso).length);
  readonly completados = computed<number>(() => this.todos().filter((c) => this.situacion(c) === 'completado').length);

  readonly continuar = computed<CursoLista[]>(() =>
    this.todos().filter((c) => this.situacion(c) === 'progreso')
      .sort((a, b) => (b.ultimo ?? '').localeCompare(a.ultimo ?? '')).slice(0, 3));

  readonly filtrados = computed<CursoLista[]>(() => {
    const q = this.q().trim().toLowerCase();
    return this.todos().filter((c) => {
      if (q && !`${c.titulo} ${c.subtitulo} ${c.instructor}`.toLowerCase().includes(q)) return false;
      if (this.nivel() && c.nivel !== this.nivel()) return false;
      const s = this.situacion(c);
      switch (this.estado()) {
        case 'progreso': return s === 'progreso';
        case 'completados': return s === 'completado';
        case 'nuevos': return s === 'nuevo';
        default: return true;
      }
    });
  });

  ngOnInit(): void {
    this.cargar();
    // Tiempo real: cursos nuevos, cambios de contenido o de tu plan se reflejan solos
    this.rt.cambios('cursos', 'acceso').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.cargar());
  }

  private cargar(): void {
    this.api.cursos(this.modulo).subscribe({
      next: (l) => { this.todos.set(l); this.cargado.set(true); },
      error: () => this.cargado.set(true),
    });
  }

  portada(id: number): string { return portadaUrl(id); }
  dur(seg: number): string { return duracionTxt(seg); }
  nivelTxt(n: string): string { return NIVELES[n] ?? n; }
  pct(c: CursoLista): number {
    if (c.duracion_seg > 0) return Math.min(100, Math.round((c.visto_seg / c.duracion_seg) * 100));
    return c.total ? Math.round((c.hechas / c.total) * 100) : 0;
  }

  situacion(c: CursoLista): Situacion {
    if (!c.acceso) return 'bloqueado';
    if (c.total > 0 && c.hechas >= c.total) return 'completado';
    if (c.hechas > 0) return 'progreso';
    return 'nuevo';
  }
}