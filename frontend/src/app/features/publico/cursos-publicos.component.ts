import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, ViewChild,
  computed, effect, inject, input, signal,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { LeccionVisorComponent } from '../aprende/leccion-visor.component';
import { LeccionCarga, NIVELES, duracionTxt, portadaUrl } from '../aprende/aprende.service';
import { IconComponent } from '../../shared/icon.component';
import { CursoPublico, CursosPublicosService, LeccionPublica } from './cursos-publicos.service';

/** Normaliza nombres de plan para compararlos sin importar mayúsculas ni espacios. */
const norm = (s: string): string => (s ?? '').trim().toLowerCase();

@Component({
  selector: 'app-cursos-publicos',
  imports: [RouterLink, IconComponent, LeccionVisorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (lista().length) {
      <section class="bloque" [class.seccion]="modo() === 'seccion'">
        <div class="cab">
          <span class="eyebrow">Capacitación</span>
          <h3>{{ titulo() }}</h3>
          <p>{{ nota() }}</p>
        </div>

        <div class="grid">
          @for (c of lista(); track c.id) {
            <article class="curso" tabindex="0" role="button" [attr.aria-label]="'Ver el curso ' + c.titulo" (click)="abrir(c)" (keyup.enter)="abrir(c)">
              <div class="thumb">
                @if (c.portada) { <img [src]="portada(c.id)" alt="" loading="lazy" /> } @else { <span class="t-ico"><app-icon name="graduation-cap" [size]="30" /></span> }
                <span class="play"><app-icon name="play" [size]="30" /></span>
              </div>
              <div class="c-body">
                <div class="c-meta">
                  <span class="nivel">{{ nivelTxt(c.nivel) }}</span>
                  @if (c.destacado) { <span class="dest">Destacado</span> }
                </div>
                <h4>{{ c.titulo }}</h4>
                @if (c.subtitulo) { <p>{{ c.subtitulo }}</p> }
                @if (c.instructor) { <small class="inst">{{ c.instructor }}</small> }
                @if (modo() === 'incrustado' && filtro() !== 'general') {
                  <span class="alcance" [class.solo]="esSoloPlan(c)">
                    <app-icon [name]="esSoloPlan(c) ? 'lock' : 'check'" [size]="12" /> {{ alcance(c) }}
                  </span>
                }
                <div class="pie">
                  <span><app-icon name="video" [size]="13" /> {{ c.n_lecciones }} {{ c.n_lecciones === 1 ? 'lección' : 'lecciones' }}</span>
                  <span><app-icon name="clock" [size]="13" /> {{ dur(c.duracion_seg) }}</span>
                </div>
              </div>
            </article>
          }
        </div>
      </section>
    }

    @if (sel(); as c) {
      <dialog #dlg class="overlay" [attr.aria-label]="c.titulo" (close)="cerrar()" (cancel)="$event.preventDefault(); cerrar()" (click)="alFondo($event)">
        <div class="modal">
          <button type="button" class="cerrar" aria-label="Cerrar" (click)="cerrar()"><app-icon name="x" [size]="20" /></button>
          <div class="m-grid">
            <div class="m-izq">
              <div class="escena">
                @if (previa(); as p) {
                  <app-leccion-visor [leccion]="p" />
                } @else {
                  <div class="ph">
                    <app-icon [name]="cargandoPrevia() ? 'play' : 'lock'" [size]="42" />
                    <p>{{ cargandoPrevia() ? 'Cargando vista previa…' : (errorPrevia() || 'Este curso no tiene vista previa gratuita') }}</p>
                  </div>
                }
              </div>

              <h3>{{ c.titulo }}</h3>
              @if (c.subtitulo) { <p class="sub">{{ c.subtitulo }}</p> }
              <div class="datos">
                <span><app-icon name="video" [size]="15" /> {{ c.n_lecciones }} lecciones</span>
                <span><app-icon name="clock" [size]="15" /> {{ dur(c.duracion_seg) }}</span>
                <span><app-icon name="layers" [size]="15" /> {{ nivelTxt(c.nivel) }}</span>
                @if (c.instructor) { <span><app-icon name="user" [size]="15" /> {{ c.instructor }}</span> }
              </div>
              <button type="button" class="cta-m" (click)="verPlanes()">Ver planes para desbloquear <app-icon name="right" [size]="16" /></button>
              @if (c.descripcion) { <p class="desc">{{ c.descripcion }}</p> }

              <h4 class="t-cont">Contenido del curso</h4>
              @for (s of c.secciones; track $index; let si = $index) {
                <div class="sec">
                  <button type="button" class="sec-cab" [attr.aria-expanded]="abierta(si)" (click)="alternar(si)">
                    <span class="s-t"><b>{{ s.titulo }}</b><small>{{ s.lecciones.length }} {{ s.lecciones.length === 1 ? 'lección' : 'lecciones' }}</small></span>
                    <app-icon name="arrow-down" [size]="16" [class.giro]="abierta(si)" />
                  </button>
                  @if (abierta(si)) {
                    <ul>
                      @for (l of s.lecciones; track l.id) {
                        <li>
                          @if (l.vista_previa) {
                            <button type="button" class="lec libre" [class.act]="previaId() === l.id" (click)="verPrevia(l)">
                              <app-icon name="play" [size]="16" />
                              <span class="l-t">{{ l.titulo }}</span>
                              <span class="pill">Vista previa</span>
                              <small>{{ dur(l.duracion_seg) }}</small>
                            </button>
                          } @else {
                            <div class="lec bloq">
                              <app-icon name="lock" [size]="16" />
                              <span class="l-t">{{ l.titulo }}</span>
                              <small>{{ dur(l.duracion_seg) }}</small>
                            </div>
                          }
                        </li>
                      }
                    </ul>
                  }
                </div>
              }
            </div>

            <aside class="m-der">
              <div class="acceso">
                <span class="a-ico"><app-icon name="shield-check" [size]="24" /></span>
                <h4>Desbloquea todas las lecciones</h4>
                <p>Contrata un plan que incluya este curso y accede a todo el contenido, con tu progreso guardado.</p>
                <div class="incluido">
                  <small>Incluido en</small>
                  <div class="chips">
                    @for (p of c.planes; track p) { <span class="chip">{{ p }}</span> }
                    @empty { <span class="chip">Todos los planes del paquete</span> }
                  </div>
                </div>
                <button type="button" class="btn primary" (click)="verPlanes()">Ver planes <app-icon name="right" [size]="16" /></button>
                <a class="btn" routerLink="/login">Ya tengo cuenta</a>
                <ul class="beneficios">
                  <li><app-icon name="check" [size]="15" /> Acceso inmediato tras el pago</li>
                  <li><app-icon name="check" [size]="15" /> Avanza a tu ritmo, desde cualquier dispositivo</li>
                  <li><app-icon name="check" [size]="15" /> Tu progreso se guarda automáticamente</li>
                </ul>
              </div>
            </aside>
          </div>
        </div>
      </dialog>
    }
  `,
  styles: [`
    :host {
      --verde: #06b86a; --verde-2: #048a50; --verde-3: #036b3d; --menta: #e5f8ee;
      --navy: #1b2438; --navy-2: #243049; --navy-3: #111a2c; --ambar: #f5a524;
      --bg: #f3f7f5; --ink: #142033; --muted: #58657a; --line: #dbe6e1;
      --ease: cubic-bezier(.2, .8, .2, 1);
      display: block; color: var(--ink);
    }
    * { box-sizing: border-box; }

    /* ───────── Bloque de cursos ───────── */
    .bloque { container-type: inline-size; }
    .bloque.seccion { max-width: 1180px; margin: 0 auto; padding: 84px 20px 20px; }
    .cab { margin-bottom: 18px; }
    .eyebrow { display: inline-flex; align-items: center; gap: 10px; font-size: .72rem; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; color: var(--verde-2); }
    .eyebrow::before { content: ''; width: 24px; height: 3px; border-radius: 2px; background: var(--verde); }
    .cab h3 { margin: 8px 0 6px; font-size: clamp(1.25rem, 2.2vw, 1.5rem); font-weight: 800; letter-spacing: -.025em; }
    .cab p { margin: 0; color: var(--muted); line-height: 1.6; font-size: .92rem; }

    /* Cuadrícula: 3 columnas; 4 si hay mucho ancho; 2 si el contenedor es angosto */
    .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
    @container (min-width: 900px) { .grid { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 18px; } }
    @container (max-width: 479px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }

    .curso { display: flex; flex-direction: column; min-width: 0; overflow: hidden; background: #fff; border: 1.5px solid var(--line); border-radius: 16px; cursor: pointer;
      transition: transform .3s var(--ease), box-shadow .3s, border-color .25s; }
    .curso:hover, .curso:focus-visible { transform: translateY(-4px); border-color: rgb(4 138 80 / .55); box-shadow: 0 24px 44px -28px rgb(17 26 44 / .55); outline: 0; }
    .curso:focus-visible { box-shadow: 0 0 0 3px rgb(6 184 106 / .45); }
    .thumb { position: relative; display: grid; place-items: center; aspect-ratio: 16 / 9; overflow: hidden; color: rgb(255 255 255 / .9);
      background: radial-gradient(70% 90% at 100% 0%, rgb(6 184 106 / .38), transparent 60%), linear-gradient(135deg, var(--navy), var(--navy-2)); box-shadow: inset 0 -3px 0 var(--verde); }
    .thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform .5s var(--ease); }
    .curso:hover .thumb img { transform: scale(1.06); }
    .play { position: absolute; display: grid; place-items: center; width: 50px; height: 50px; border-radius: 50%; color: var(--navy-3); background: var(--verde); box-shadow: 0 12px 24px -10px rgb(0 0 0 / .6); opacity: 0; transform: scale(.8); transition: .3s var(--ease); }
    .curso:hover .play, .curso:focus-visible .play { opacity: 1; transform: none; }
    .c-body { display: flex; flex-direction: column; gap: 6px; flex: 1; padding: 12px 14px 14px; }
    .c-meta { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .nivel { padding: 2px 9px; border-radius: 999px; font-size: .66rem; font-weight: 700; color: var(--verde-2); background: var(--menta); }
    .dest { padding: 2px 9px; border-radius: 999px; font-size: .66rem; font-weight: 800; color: #4a2f00; background: var(--ambar); }
    .c-body h4 { margin: 0; font-size: .92rem; line-height: 1.3; letter-spacing: -.01em; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
    .c-body p { margin: 0; color: var(--muted); font-size: .78rem; line-height: 1.45; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
    .inst { color: var(--muted); font-size: .74rem; }

    /* Etiqueta de alcance: "Todos los planes" o "Solo plan X" */
    .alcance { display: inline-flex; align-items: center; gap: 5px; align-self: flex-start; max-width: 100%; padding: 3px 9px; border-radius: 8px; font-size: .68rem; font-weight: 700; line-height: 1.3; color: var(--verde-3); background: var(--menta); overflow-wrap: anywhere; }
    .alcance app-icon { flex: none; }
    .alcance.solo { color: #1b2a55; background: #e4e9f7; }

    .pie { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: auto; padding-top: 10px; border-top: 1px solid #ecf2ef; color: var(--muted); font-size: .72rem; }
    .pie span { display: inline-flex; align-items: center; gap: 5px; }

    /* Celular: carrusel horizontal */
    @media (max-width: 720px) {
      .bloque.seccion { padding-top: 64px; }
      .grid { display: flex; gap: 12px; margin: 0 -16px; padding: 4px 16px 10px; overflow-x: auto; scroll-snap-type: x mandatory; scroll-padding: 0 16px; scrollbar-width: none; -webkit-overflow-scrolling: touch; overscroll-behavior-x: contain; }
      .grid::-webkit-scrollbar { display: none; }
      .curso { flex: 0 0 74%; scroll-snap-align: start; }
      .curso:hover { transform: none; }
      .play { opacity: 1; transform: none; width: 44px; height: 44px; }
    }
    @media (max-width: 380px) { .curso { flex-basis: 84%; } }

    /* ───────── Modal (elemento <dialog> nativo: capa superior, Escape y foco gestionados por el navegador) ───────── */
    .overlay { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 24px 16px; border: 0; background: transparent; color: inherit; overflow-y: auto; overscroll-behavior: contain; }
    .overlay[open] { display: grid; place-items: start center; animation: fade .2s; }
    .overlay::backdrop { background: rgb(17 26 44 / .78); backdrop-filter: blur(4px); }
    @keyframes fade { from { opacity: 0; } }
    @keyframes pop { from { opacity: 0; transform: translateY(18px) scale(.98); } }
    .modal { position: relative; width: min(1120px, 100%); background: #fff; border-radius: 22px; box-shadow: 0 40px 100px -30px rgb(0 0 0 / .7); animation: pop .3s var(--ease); }
    .cerrar { position: absolute; top: 14px; right: 14px; z-index: 3; display: grid; place-items: center; width: 40px; height: 40px; border: 0; border-radius: 50%; color: #fff; background: var(--navy); box-shadow: inset 0 -3px 0 var(--verde), 0 8px 18px -8px rgb(0 0 0 / .6); cursor: pointer; transition: transform .2s; }
    .cerrar:hover { transform: rotate(90deg); }
    .cerrar:focus-visible, .btn:focus-visible, .cta-m:focus-visible, .sec-cab:focus-visible, .lec:focus-visible { outline: 3px solid rgb(6 184 106 / .55); outline-offset: 2px; }
    .m-grid { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 28px; padding: 24px; align-items: start; }
    .m-izq { min-width: 0; }
    .escena { margin-bottom: 18px; border-radius: 14px; overflow: hidden; }
    .ph { display: grid; place-content: center; justify-items: center; gap: 10px; aspect-ratio: 16 / 9; padding: 20px; text-align: center; color: rgb(255 255 255 / .9);
      background: radial-gradient(70% 90% at 100% 0%, rgb(6 184 106 / .35), transparent 60%), linear-gradient(135deg, var(--navy), var(--navy-2)); }
    .ph p { margin: 0; font-size: .92rem; }
    .m-izq h3 { margin: 0 40px 4px 0; font-size: clamp(1.25rem, 2.4vw, 1.5rem); letter-spacing: -.025em; overflow-wrap: anywhere; }
    .sub { margin: 0 0 12px; color: var(--muted); }
    .datos { display: flex; gap: 8px 18px; flex-wrap: wrap; margin-bottom: 14px; color: #34405e; font-size: .85rem; }
    .datos span { display: inline-flex; align-items: center; gap: 8px; }
    .datos app-icon { color: var(--verde-2); }
    .cta-m { display: none; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 46px; margin-bottom: 14px; border: 0; border-radius: 12px; font: inherit; font-weight: 700; color: var(--navy-3); background: var(--verde); cursor: pointer; }
    .desc { margin: 0 0 8px; color: #34405e; line-height: 1.75; white-space: pre-line; overflow-wrap: anywhere; }
    .t-cont { margin: 22px 0 10px; font-size: 1.05rem; }
    .sec { border: 1px solid var(--line); border-radius: 14px; overflow: hidden; } .sec + .sec { margin-top: 8px; }
    .sec-cab { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 14px 16px; border: 0; background: var(--bg); font: inherit; text-align: left; cursor: pointer; }
    .s-t { display: flex; flex-direction: column; min-width: 0; } .s-t b { font-size: .92rem; } .s-t small { color: var(--muted); font-size: .76rem; }
    .sec-cab app-icon { flex: none; color: var(--muted); transition: transform .25s; } .giro { transform: rotate(180deg); }
    .sec ul { list-style: none; margin: 0; padding: 4px 6px 8px; }
    .lec { display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 12px; border: 0; border-radius: 10px; background: none; font: inherit; font-size: .88rem; text-align: left; color: inherit; }
    .lec .l-t { flex: 1; min-width: 0; overflow-wrap: anywhere; } .lec small { flex: none; color: var(--muted); font-size: .76rem; }
    .lec.libre { cursor: pointer; color: var(--verde-2); font-weight: 600; } .lec.libre:hover { background: var(--menta); } .lec.libre.act { background: #d6f3e5; }
    .lec.bloq { color: #7a869f; }
    .pill { flex: none; padding: 2px 10px; border-radius: 999px; font-size: .68rem; font-weight: 700; color: var(--verde-3); background: #d1f3e2; }
    .m-der { position: sticky; top: 16px; }
    .acceso { display: flex; flex-direction: column; gap: 12px; padding: 22px; color: #fff; border-radius: 18px; background: linear-gradient(170deg, var(--navy), var(--navy-2)); box-shadow: inset 0 -3px 0 var(--verde); }
    .a-ico { display: grid; place-items: center; width: 48px; height: 48px; border-radius: 14px; color: var(--navy-3); background: var(--verde); }
    .acceso h4 { margin: 4px 0 0; font-size: 1.15rem; letter-spacing: -.02em; } .acceso p { margin: 0; color: #b4c0d8; font-size: .88rem; line-height: 1.6; }
    .incluido small { display: block; margin-bottom: 8px; color: #7ee0b0; font-size: .72rem; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; }
    .chips { display: flex; gap: 6px; flex-wrap: wrap; } .chip { padding: 4px 11px; border-radius: 8px; font-size: .74rem; font-weight: 600; color: #dbe5fb; background: rgb(255 255 255 / .12); }
    .btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 46px; border-radius: 12px; border: 1.5px solid rgb(255 255 255 / .35); background: transparent; color: #fff; font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; transition: transform .2s, background .2s, box-shadow .2s; }
    .btn:hover { background: rgb(255 255 255 / .1); transform: translateY(-1px); }
    .btn.primary { color: var(--navy-3); font-weight: 700; background: var(--verde); border-color: transparent; box-shadow: 0 12px 26px -12px rgb(6 184 106 / .9); } .btn.primary:hover { background: #12cf7b; }
    .beneficios { list-style: none; display: flex; flex-direction: column; gap: 8px; margin: 4px 0 0; padding: 14px 0 0; border-top: 1px solid rgb(255 255 255 / .15); font-size: .82rem; color: #dbe5fb; }
    .beneficios li { display: flex; align-items: center; gap: 8px; } .beneficios app-icon { flex: none; color: var(--verde); }

    @media (max-width: 900px) {
      .overlay { padding: 0; }
      .modal { min-height: 100%; border-radius: 0; }
      .m-grid { grid-template-columns: 1fr; gap: 18px; padding: 14px 14px 28px; }
      .m-der { position: static; }
      .cerrar { position: fixed; top: 10px; right: 10px; }
      .escena { margin-top: 44px; }
      .cta-m { display: inline-flex; }
      .m-izq h3 { margin-right: 0; }
    }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
  `],
})
export class CursosPublicosComponent implements OnInit {
  private readonly svc: CursosPublicosService = inject(CursosPublicosService);

  /** 'todos' | 'general' | id de módulo (menor, mayor, perucompras) */
  readonly filtro = input<string>('todos');
  /** Nombre del plan elegido. Con módulo: muestra los de todo el módulo + los de ese plan. */
  readonly plan = input<string>('');
  readonly modo = input<'incrustado' | 'seccion'>('incrustado');
  readonly titulo = input<string>('Cursos incluidos');

  readonly sel = signal<CursoPublico | null>(null);
  readonly previa = signal<LeccionCarga | null>(null);
  readonly previaId = signal<number | null>(null);
  readonly cargandoPrevia = signal<boolean>(false);
  readonly errorPrevia = signal<string>('');
  readonly cerradas = signal<Set<number>>(new Set<number>());

  /**
   * Regla de los datos: `planes` vacío = curso de todo el módulo;
   * con nombres = solo de esos planes. Para un módulo se muestran los de todo el módulo
   * y, si hay plan elegido, los de ese plan.
   */
  readonly lista = computed<CursoPublico[]>(() => {
    const f = this.filtro();
    const todos = this.svc.cursos();
    if (f === 'todos') return todos;
    if (f === 'general') return todos.filter((c) => !c.modulo);
    const p = norm(this.plan());
    return todos.filter((c) => {
      if (c.modulo !== f) return false;
      const planes = c.planes ?? [];
      if (!planes.length) return true;
      return p !== '' && planes.some((x) => norm(x) === p);
    });
  });

  /** Texto bajo el título: explica qué se está viendo. */
  readonly nota = computed<string>(() => {
    if (this.filtro() === 'general' || this.filtro() === 'todos') {
      return 'Cursos prácticos en video. Mira la primera lección gratis antes de decidir.';
    }
    const p = this.plan().trim();
    return p
      ? `Incluidos al contratar el plan ${p}: los de todo el módulo y los exclusivos de este plan. Mira la primera lección gratis.`
      : 'Incluidos con tu suscripción. Mira la primera lección gratis antes de decidir.';
  });

  /** En cuanto aparece el <dialog> en pantalla se abre como modal (capa superior del navegador). */
  @ViewChild('dlg')
  set dlg(ref: ElementRef<HTMLDialogElement> | undefined) {
    const d = ref?.nativeElement;
    if (d && !d.open && typeof d.showModal === 'function') d.showModal();
  }

  constructor() {
    // Bloquea el scroll del fondo mientras el modal está abierto
    effect(() => { document.body.style.overflow = this.sel() ? 'hidden' : ''; });
    // Escape cierra el modal aunque el reproductor tenga el foco (se escucha en fase de captura)
    effect((onCleanup) => {
      if (!this.sel()) return;
      const h = (e: KeyboardEvent): void => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.cerrar(); }
      };
      document.addEventListener('keydown', h, true);
      onCleanup(() => document.removeEventListener('keydown', h, true));
    });
    inject(DestroyRef).onDestroy(() => { document.body.style.overflow = ''; });
  }

  ngOnInit(): void { this.svc.cargar(); }

  portada(id: number): string { return portadaUrl(id); }
  dur(seg: number): string { return duracionTxt(seg); }
  nivelTxt(n: string): string { return NIVELES[n] ?? n; }
  abierta(i: number): boolean { return !this.cerradas().has(i); }

  /** true si el curso es exclusivo de uno o más planes. */
  esSoloPlan(c: CursoPublico): boolean { return (c.planes ?? []).length > 0; }

  /** "Todos los planes" o "Solo plan X". */
  alcance(c: CursoPublico): string {
    const pl = c.planes ?? [];
    if (!pl.length) return 'Todos los planes';
    return pl.length === 1 ? `Solo plan ${pl[0]}` : `Solo planes ${pl.join(', ')}`;
  }

  alternar(i: number): void {
    this.cerradas.update((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  }

  abrir(c: CursoPublico): void {
    this.sel.set(c);
    this.cerradas.set(new Set<number>());
    this.previa.set(null);
    this.previaId.set(null);
    this.errorPrevia.set('');
    const primera = c.secciones.flatMap((s) => s.lecciones).find((l) => l.vista_previa);
    if (primera) this.verPrevia(primera);
  }

  verPrevia(l: LeccionPublica): void {
    this.previaId.set(l.id);
    this.previa.set(null);
    this.errorPrevia.set('');
    this.cargandoPrevia.set(true);
    this.svc.vistaPrevia(l.id).subscribe({
      next: (p) => { if (this.previaId() === l.id) { this.previa.set(p); this.cargandoPrevia.set(false); } },
      error: (e: HttpErrorResponse) => {
        this.cargandoPrevia.set(false);
        this.errorPrevia.set(typeof e.error?.detail === 'string' ? e.error.detail : 'No se pudo cargar la vista previa');
      },
    });
  }

  /** Clic en el fondo oscuro (fuera de la ventana) cierra el modal. */
  alFondo(e: MouseEvent): void {
    if (e.target === e.currentTarget) this.cerrar();
  }

  cerrar(): void { if (this.sel()) { this.sel.set(null); this.previa.set(null); } }

  verPlanes(): void {
    this.cerrar();
    setTimeout(() => document.getElementById('planes')?.scrollIntoView({ behavior: 'smooth' }), 60);
  }
}