import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, DestroyRef, Directive, ElementRef, OnDestroy, OnInit,
  afterNextRender, computed, inject, input, signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PublicoRealtimeService } from '../../core/publico-realtime.service';
import { CarritoService, ModoPlan } from '../../core/carrito.service';
import { BeneficioPub, CatalogoPub, PlanPub, PublicoService, ServicioPub } from './publico.service';
import { CursosPublicosComponent } from './cursos-publicos.component';
import { AnunciosBarraComponent } from '../anuncios/anuncios-barra.component';
import { WhatsappFlotanteComponent } from './whatsapp-flotante.component';

interface Paquete { id: string; nombre: string; desc: string; icono: string; planes: PlanPub[]; servicios: ServicioPub[]; }
interface PrecioCard { monto: number; unidad: string; equiv: string; }
type Tipo = 'persona' | 'empresa';
type Periodo = 'mensual' | 'anual';
/** Selección propia de cada paquete: solo plan y modalidad. Tipo y periodo son del pedido entero. */
interface EstadoPaq { plan: PlanPub['id'] | ''; modo: ModoPlan | ''; }
const ESTADO_INICIAL: EstadoPaq = { plan: '', modo: '' };

const NOMBRE_MODULO: Record<string, string> = {
  perucompras: 'Perú Compras', mayor: 'Contratos Mayores', menor: 'Contratos Menores',
};
const BASE = [
  { id: 'menor', nombre: 'Contratos Menores', desc: 'Búsqueda y cotización de contrataciones menores', icono: 'doc' },
  { id: 'mayor', nombre: 'Contratos Mayores', desc: 'Búsqueda y cotización de contrataciones en SEACE', icono: 'civic' },
  { id: 'perucompras', nombre: 'Perú Compras', desc: 'Inteligencia comercial, catálogos electrónicos y capacitación', icono: 'cart' },
];
/** Paquete que se marca como "Más popular" y se abre por defecto. */
const POPULAR = 'perucompras';



/** Logo: copia logo-multilimpsac.png a src/assets/. Si usas /public, cambia a 'logo-multilimpsac.png'. */
const LOGO = 'logo-multilimpsac.png';

/** Cintas del inicio: cada item es una foto de producto. */
interface Tira { ico: string; label: string; src?: string; }
const IMG = 'productos/';
/** Foto por nombre de archivo. `ico` solo se usa si no hubiera `src`. */
const foto = (archivo: string): Tira => ({ ico: 'tacho', label: '', src: IMG + archivo });

/** Cinta A: 15 fotos. */
const CINTA_A: Tira[] = [
 'recogedor.jpg', 'escoba.jpg', 'tacho.jpg', 'toallas.jpg', 'escobilla.jpg', 'jabon.jpg', 
 'desinfectante.jpg', 'trapeador.png', 'tacho_metal.jpg',

].map(foto);

/** Cinta B: 14 fotos. */
const CINTA_B: Tira[] = [
 'papel.jpg', 'dispensador.jpg', 'alcohol.webp', 'detergentes.jpg', 'esponjas.avif', 'pastillas.jpg', 
 'carrito.webp', 'paños.jpg', 'jaladores.jpg', 'atrapapolvo.jpg',  

].map(foto);

/** Iconos de trazo (24x24). Todo el set vive aquí, sin dependencias externas ni emojis. */
const ICONOS: Record<string, string> = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-4-4',
  users: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6.5 8c0-3 2.9-5 6.5-5s6.5 2 6.5 5M16 5a3.2 3.2 0 0 1 0 6.2M18.5 14.8c1.8.7 3 2.2 3 4.2',
  bolt: 'M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z',
  shield: 'M12 3.5 5 6v5.5c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6l-7-2.5ZM9 12l2 2 4-4',
  doc: 'M7 3.5h7l4 4V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Zm7 0V8h4M9 12.5h6M9 16h6',
  civic: 'M3.5 9 12 4l8.5 5M5.5 9.5V17M10 9.5V17M14 9.5V17M18.5 9.5V17M3.5 20h17M4.5 17h15',
  cart: 'M3 4h2.5l2 10.5h10L19.5 8H6.5M9.5 19.5h.01M16.5 19.5h.01',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  up: 'M12 19V5M5.5 11.5 12 5l6.5 6.5',
  right: 'M5 12h14M13 6l6 6-6 6',
  chat: 'M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-7l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5Z',
  star: 'M12 4l2.4 5 5.4.7-4 3.8 1 5.4L12 16.3 7.2 18.9l1-5.4-4-3.8 5.4-.7L12 4Z',
  chevron: 'm6 9 6 6 6-6',
  lock: 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Z',
  bell: 'M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9ZM10 20a2 2 0 0 0 4 0',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4.5V12l3 2',
  layers: 'M12 3 3 7.5 12 12l9-4.5L12 3Zm-9 9 9 4.5 9-4.5M3 16.5 12 21l9-4.5',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6 6 18',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z',

  tacho: 'M4 7h16M10 4h4M6 7l1 12.2A1.8 1.8 0 0 0 8.8 21h6.4a1.8 1.8 0 0 0 1.8-1.8L18 7M10 11v6M14 11v6',
  recogedor: 'M3 17.5 15 14l6 3.5V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-1.5ZM15 14 18.5 4.5M16.5 4h4',
  spray: 'M7 21V12a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v9H7ZM9 10V6h5l3-2M18.5 8.5h.01M20.5 10.5h.01M18.5 12.5h.01M11 15h2',
  toalla: 'M6 6c0-1.1 2.7-2 6-2s6 .9 6 2-2.7 2-6 2-6-.9-6-2ZM6 6v11c0 1.1 2.7 2 6 2s6-.9 6-2V6M9.5 12.5c.8.3 1.6.4 2.5.4s1.7-.1 2.5-.4',
  papel: 'M5 7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V7ZM9 16v3a1.5 1.5 0 0 0 3 0v-3M9.5 9h5',
  trapeador: 'M17 3 11 13M6 14h8l1.5 4h-11L6 14ZM7 18l-.6 3M10 18v3M13 18l.6 3',
  jabon: 'M9 21h6a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1ZM12 11V6.5M12 6.5h4.5M10 4h4',
  balde: 'M5 8h14l-1.4 11a2 2 0 0 1-2 1.7H8.4a2 2 0 0 1-2-1.7L5 8ZM5 8c0-1.7 3.1-3 7-3s7 1.3 7 3M8 13h8',
};

/** Icono SVG reutilizable (sin emojis). */
@Component({
  selector: 'app-ico',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.width.px]': 'size()', '[style.height.px]': 'size()' },
  template: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path [attr.d]="d()" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg>`,
  styles: [`:host { display: inline-flex; flex: none; } svg { width: 100%; height: 100%; }`],
})
export class IcoComponent {
  readonly n = input.required<string>();
  readonly size = input<number>(20);
  readonly d = computed<string>(() => ICONOS[this.n()] ?? '');
}

/** Aparece con fade + slide cuando entra al viewport (solo visual). */
@Directive({ selector: '[reveal]', host: { class: 'rv' } })
export class RevealDirective {
  constructor() {
    const el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof IntersectionObserver === 'undefined') { el.classList.add('in'); return; }
      const io = new IntersectionObserver(([e]) => {
        if (e.isIntersecting) { el.classList.add('in'); io.disconnect(); }
      }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
      io.observe(el);
      destroyRef.onDestroy(() => io.disconnect());
    });
  }
}

@Component({
  selector: 'app-inicio',
  imports: [WhatsappFlotanteComponent, RouterLink, NgTemplateOutlet, RevealDirective, IcoComponent, CursosPublicosComponent, AnunciosBarraComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:scroll)': 'onScroll()' },
  styleUrl: './inicio.page.css',
  template: `
    <div class="progress" aria-hidden="true"></div>
    <app-anuncios-barra />

    <!-- ───────── Barra superior (verde de marca + barra de navegación azul marino) ───────── -->
    <header class="nav" [class.sc]="scrolled()">
      <div class="nav-top">
        <div class="wrap nav-top-in">
          <button type="button" class="marca" (click)="arriba()" aria-label="Ir al inicio">
            <img class="logo-img" [src]="logo" [alt]="nombre()" />
          </button>
          <div class="acciones">
            <a class="btn ghost sm" routerLink="/login">Ingresar</a>
            @if (hayPlanes()) { <button type="button" class="btn dark sm" (click)="ir('planes')">Ver paquetes</button> }
            <button type="button" class="burger" (click)="menu.set(!menu())" [attr.aria-expanded]="menu()" aria-label="Abrir menú">
              <app-ico [n]="menu() ? 'close' : 'menu'" [size]="22" />
            </button>
          </div>
        </div>
      </div>
      <nav class="nav-bar" [class.open]="menu()" aria-label="Principal">
        <div class="wrap nav-bar-in">
          <button type="button" (click)="arriba()">Inicio</button>
          @if (hayPlanes()) { <button type="button" (click)="ir('planes')">Paquetes y precios</button> }
          <button type="button" (click)="ir('plataforma')">Plataforma</button>
          <button type="button" (click)="ir('cursos')">Cursos</button>
          <button type="button" (click)="ir('proceso')">Cómo funciona</button>
          <button type="button" (click)="ir('faq')">Preguntas</button>
        </div>
      </nav>
    </header>

    <!-- ───────── Portada: texto + cintas (izquierda) · título del admin + paquetes (derecha) ───────── -->
    <section class="hero">
      <div class="wrap hero-in" [class.solo]="!paquetes().length">
        <aside class="hero-izq">
            <h1>Nuestros productos</h1>
            <p>Elige, compara y contrata en minutos.</p>

          <div class="cintas" aria-hidden="true">
            <div class="cinta">
              <div class="cinta-in">
                @for (t of cintaA; track $index) { <ng-container [ngTemplateOutlet]="tira" [ngTemplateOutletContext]="{ $implicit: t }" /> }
              </div>
            </div>
            <div class="cinta inv">
              <div class="cinta-in">
                @for (t of cintaB; track $index) { <ng-container [ngTemplateOutlet]="tira" [ngTemplateOutletContext]="{ $implicit: t }" /> }
              </div>
            </div>
          </div>
        </aside>

        <div class="hero-der">
          @if (paquetes().length) {
            <section id="planes" class="paq-zona" aria-label="Paquetes y precios">

              <div class="der-cab">
                <div class="der-tt">
                  @if (cfg('sitio_titular')) { <h2>{{ cfg('sitio_titular') }}</h2> }
                  @if (cfg('sitio_subtitulo')) { <p>{{ cfg('sitio_subtitulo') }}</p> }
                </div>
                <div class="sg-ctls">
                  <div class="ctl">
                    <span class="ctl-lab">Contratas como</span>
                    <div class="seg" [attr.data-i]="tipo() === 'empresa' ? 1 : 0" role="group" aria-label="Tipo de cuenta">
                      <span class="thumb"></span>
                      <button type="button" [class.on]="tipo() === 'persona'" [attr.aria-pressed]="tipo() === 'persona'" (click)="cambiarCuenta({ tipo: 'persona' })">Persona</button>
                      <button type="button" [class.on]="tipo() === 'empresa'" [attr.aria-pressed]="tipo() === 'empresa'" (click)="cambiarCuenta({ tipo: 'empresa' })">Empresa</button>
                    </div>
                  </div>
                  <div class="ctl">
                    <span class="ctl-lab">Pagas</span>
                    <div class="seg" [attr.data-i]="periodo() === 'anual' ? 1 : 0" role="group" aria-label="Periodo de pago">
                      <span class="thumb"></span>
                      <button type="button" [class.on]="periodo() === 'mensual'" [attr.aria-pressed]="periodo() === 'mensual'" (click)="cambiarCuenta({ periodo: 'mensual' })">Mensual</button>
                      <button type="button" [class.on]="periodo() === 'anual'" [attr.aria-pressed]="periodo() === 'anual'" (click)="cambiarCuenta({ periodo: 'anual' })">
                        Anual @if (ahorroMax() > 0) { <i class="sv">-{{ ahorroMax() }}%</i> }
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              @if (avisoPrecio()) { <p class="aviso-precio" role="status">{{ avisoPrecio() }}</p> }

              <div class="pk-grid" #grid (scroll)="onCarrusel(grid)">
          @for (p of paquetesVista(); track p.id) {
            <article reveal class="pk" [class.pop]="p.id === popular" [class.on]="sel() === p.id" (click)="sel.set(p.id)">
              @if (p.id === popular) {
                <span class="pk-tab">Más popular</span>
              }
              <div class="pk-card">
                <header class="pk-head">
                  <span class="pk-ico"><app-ico [n]="p.icono" [size]="22" /></span>
                  <div class="pk-tt">
                    <b>{{ p.nombre }}</b>
                    <small>{{ p.desc }}</small>
                  </div>
                  <span class="pk-radio" aria-hidden="true"><app-ico n="check" [size]="13" /></span>
                </header>

                <div class="pk-body">
                  @if (p.planes.length) {
                    @if (p.planes.length > 1) {
                      <p class="opts-t">Elige tu plan</p>
                      <div class="chips" role="radiogroup" aria-label="Plan">
                        @for (pl of p.planes; track pl.id) {
                          <button type="button" class="chip-plan" role="radio" [class.on]="planSel(p)?.id === pl.id"
                                  [attr.aria-checked]="planSel(p)?.id === pl.id" (click)="setSt(p.id, { plan: pl.id })">
                            @if (destacado(pl)) { <app-ico n="star" [size]="12" /> }
                            <span>{{ pl.nombre }}</span>
                          </button>
                        }
                      </div>
                      @if (planSel(p); as ps) {
                        @if (sub(ps)) { <p class="plan-sub">{{ sub(ps) }}</p> }
                      }
                    } @else {
                      @if (planSel(p); as ps) {
                        <p class="plan-uno">Plan: <b>{{ ps.nombre }}</b></p>
                      }
                    }

                    <p class="opts-t">Elige tu modalidad</p>
                    <div class="opts" role="radiogroup" aria-label="Modalidad">
                      @for (m of modosDef; track m.concepto) {
                          <button type="button" class="opt" role="radio" [attr.aria-checked]="modoEf(p) === m.concepto"
                                  [class.on]="modoEf(p) === m.concepto" [disabled]="!precioCard(p, m.concepto)"
                                  (click)="alternarModo(p, m.concepto)">
                            <span class="opt-dot"><app-ico n="check" [size]="12" /></span>
                          <span class="opt-txt"><b>{{ m.label }}</b><small>{{ m.desc }}</small></span>
                          <span class="opt-pr">
                            @if (precioCard(p, m.concepto); as v) {
                              @for (k of [tipo() + periodo()]; track k) {
                                <span class="pk-pr"><b>{{ soles(v.monto) }}</b><em>{{ v.unidad }}</em></span>
                              }
                              @if (v.equiv) { <small>{{ v.equiv }}</small> }
                            } @else {
                              <small>No disponible</small>
                            }
                          </span>
                        </button>
                      }
                    </div>
                    @if (!hayPrecio(p)) {
                      <p class="pk-consulta">Este plan no tiene precio para {{ combTxt() }}. Cambia el selector de arriba o escríbenos y te cotizamos.</p>
                    }

                    @if (tipo() === 'empresa' && planSel(p); as u) {
                      <ul class="pk-nota">
                        @for (n of notasEmpresa(u, 'empresa'); track n) { <li>{{ n }}</li> }
                      </ul>
                    }
                  } @else {
                    <div class="pk-solo">
                      <b>Servicios personalizados</b>
                      <span>{{ desdePaquete(p) }}</span>
                    </div>
                  }

                  @if (p.servicios.length) {
                    <p class="opts-t svc-t">Servicios opcionales · pago único</p>
                    <ul class="svc">
                      @for (s of p.servicios; track s.id) {
                        <li>
                          @if (s.precio !== null) {
                            <button type="button" class="svc-i" role="checkbox"
                                    [class.on]="carrito.servicios().includes(s.id)"
                                    [attr.aria-checked]="carrito.servicios().includes(s.id)"
                                    (click)="carrito.alternarServicio(s.id)">
                              <span class="svc-box"><app-ico n="check" [size]="12" /></span>
                              <span class="svc-n">{{ s.nombre }}</span>
                              <span class="svc-p">{{ soles(s.precio) }}</span>
                            </button>
                          } @else {
                            <a class="svc-i" routerLink="/solicitar" [queryParams]="{ servicio: s.id }">
                              <span class="svc-box"></span>
                              <span class="svc-n">{{ s.nombre }}</span>
                              <span class="svc-p">A cotizar</span>
                            </a>
                          }
                        </li>
                      }
                    </ul>
                  }
                </div>

                <div class="pk-foot">
                  @if (planSel(p); as u) {
                    @if (enPedido(p)) {
                      <button type="button" class="btn block done" (click)="quitarDe(p)">
                        <app-ico n="check" [size]="16" /> En tu pedido · Quitar
                      </button>
                    } @else if (modoEf(p)) {
                      <button type="button" class="btn block primary" (click)="agregarPaquete(p)">Agregar al pedido</button>
                    } @else if (hayPrecio(p)) {
                      <button type="button" class="btn block primary" disabled>Elige una modalidad</button>
                    } @else {
                      @if (ctaPlan(u); as url) {
                        <a class="btn out block" [href]="url" target="_blank" rel="noopener">Consultar precio</a>
                      }
                    }
                  } @else {
                    <button type="button" class="btn primary block" (click)="elegir(p.id)">
                      Ver servicios <app-ico n="right" [size]="16" />
                    </button>
                  }

                  <button type="button" class="pk-more" (click)="elegir(p.id)">
                    @if (actual()?.id === p.id) { Viendo lo que incluye } @else { Ver qué incluye }
                    <app-ico n="chevron" [size]="16" />
                  </button>
                </div>
              </div>
            </article>
          }
        </div>
        <div class="dots" role="group" aria-label="Paquetes">
          @for (p of paquetesVista(); track p.id; let i = $index) {
            <button type="button" class="dot" [class.on]="i === idx()" (click)="irA(grid, i)" [attr.aria-label]="p.nombre"></button>
          }
        </div>
        @if (idx() === 0 && paquetesVista().length > 1) {
          <p class="desliza">Desliza para ver más paquetes <app-ico n="right" [size]="14" /></p>
        }
        <p class="nota-precios">Precios en soles (S/). Toca un paquete para ver qué incluye.</p>
            </section>
          }
        </div>
      </div>
    </section>

    @if (error()) { <p class="aviso">{{ error() }}</p> }

    <!-- ───────── Detalle del paquete elegido ───────── -->
    @if (paquetes().length) {
      <section id="detalle" class="seccion det">
        <div class="det-tabs" role="tablist" aria-label="Paquetes">
          <span class="det-lab">Lo que incluye</span>
          <div class="det-pills">
            @for (q of paquetes(); track q.id) {
              <button type="button" role="tab" class="dp" [class.on]="actual()?.id === q.id" [attr.aria-selected]="actual()?.id === q.id" (click)="sel.set(q.id)">
                <app-ico [n]="q.icono" [size]="16" /> {{ q.nombre }}
              </button>
            }
          </div>
        </div>

        @if (actual(); as a) {
          @for (x of [a]; track x.id) {
            <div class="panel">
              <div class="pq-head">
                <span class="pq-ico"><app-ico [n]="x.icono" [size]="26" /></span>
                <div class="pq-txt">
                  <h3 class="tit">{{ x.nombre }}</h3>
                  <p class="sub">{{ x.desc }}</p>
                </div>
                <ul class="pq-facts">
                  @if (x.planes.length) { <li><b>{{ x.planes.length }}</b> {{ x.planes.length === 1 ? 'plan' : 'planes' }}</li> }
                  @if (x.servicios.length) { <li><b>{{ x.servicios.length }}</b> {{ x.servicios.length === 1 ? 'servicio' : 'servicios' }}</li> }
                </ul>
              </div>

              <!-- Bloque 1: Qué incluye tu plan -->
              @if (planSel(x); as ps) {
                <div class="plan-inc">
                  <div class="pi-head">
                    <span class="eyebrow">{{ x.planes.length > 1 ? 'Plan seleccionado' : 'Tu plan' }}</span>
                    <h3>{{ ps.nombre }}</h3>
                    @if (sub(ps)) { <p class="sub">{{ sub(ps) }}</p> }
                    @if (precioCard(x, modoEf(x) ?? ''); as pv) {
                      <p class="pi-precio">
                        <b>{{ soles(pv.monto) }}</b> <em>{{ pv.unidad }}</em>
                        <span>{{ modoLabel(modoEf(x)) }} · {{ tipo() === 'empresa' ? 'Empresa' : 'Persona' }}</span>
                      </p>
                    }
                    <div class="mods">
                      @for (m of modulosDe(ps); track m) { <span class="mod">{{ m }}</span> }
                    </div>
                  </div>
                  <h4 class="pi-tit">Qué incluye tu plan</h4>
                  @if (incluye(ps).length) {
                    <ul class="incluye pi-list">
                      @for (t of incluye(ps); track t) { <li>{{ t }}</li> }
                    </ul>
                  } @else {
                    <p class="vacio-col">Escríbenos y te contamos qué incluye este plan.</p>
                  }
                  @if (tipo() === 'empresa') {
                    <p class="pi-nota">Para empresas: {{ notasEmpresa(ps, 'empresa').join(' · ') }}</p>
                  }
                </div>
              }

              <!-- Bloques 2 y 3: Cursos incluidos | Servicios disponibles -->
              @if (x.id !== 'combos') {
                <div id="cursos" class="det-stack" [class.solo]="!x.servicios.length">
                  <app-cursos-publicos [filtro]="x.id" [plan]="planSel(x)?.nombre ?? ''" titulo="Cursos incluidos" />

                  @if (x.servicios.length) {
                    <div class="det-serv">
                      <div class="col-head">
                        <span class="eyebrow">Informativo</span>
                        <h3>Servicios disponibles</h3>
                        <p class="sub">Cada servicio tiene su propio precio. Para agregarlos, márcalos en la tarjeta del paquete.</p>
                      </div>
                      @for (g of grupos(x.servicios); track g.categoria) {
                        <h5 class="cat">{{ g.categoria }}</h5>
                        <ul class="lista-serv">
                          @for (s of g.items; track s.id) {
                            <li><ng-container [ngTemplateOutlet]="filaServ" [ngTemplateOutletContext]="{ $implicit: s }" /></li>
                          }
                        </ul>
                      }
                    </div>
                  }
                </div>
              }

              @if (x.planes.length > 1 && beneficios().length) {
                <h4 class="subtit">Compara los planes de {{ x.nombre }}</h4>
                <ng-container [ngTemplateOutlet]="tabla" [ngTemplateOutletContext]="{ $implicit: x.planes }" />
              }
            </div>
          }
        }
      </section>
    }

    <!-- ───────── Plataforma ───────── -->
    <section id="plataforma" class="seccion">
      <div reveal class="sec-head">
        <span class="eyebrow">Plataforma</span>
        <h2>Todo el ciclo de cotización, en un solo lugar</h2>
        <p class="sub">Desde encontrar la oportunidad hasta coordinar a tu equipo para cotizarla.</p>
      </div>
      <div class="feats">
        @for (v of ventajas; track v.t) {
          <article reveal class="feat">
            <span class="f-ico"><app-ico [n]="v.i" [size]="22" /></span>
            <h3>{{ v.t }}</h3>
            <p>{{ v.d }}</p>
          </article>
        }
      </div>
    </section>

    <!-- ───────── Servicios sin paquete ───────── -->
    @if (generales().length) {
      <section id="generales" class="seccion alt">
        <div reveal class="sec-head">
          <span class="eyebrow">Servicios</span>
          <h2>Servicios personalizados</h2>
          <p class="sub">Te acompañamos de la mano. Solicita el que necesites.</p>
        </div>
        @for (g of grupos(generales()); track g.categoria) {
          <h5 class="cat">{{ g.categoria }}</h5>
          <div class="servs">
            @for (s of g.items; track s.id) {
              <ng-container [ngTemplateOutlet]="tarjetaServ" [ngTemplateOutletContext]="{ $implicit: s }" />
            }
          </div>
        }
      </section>
    }

    <app-cursos-publicos filtro="general" modo="seccion" titulo="Capacitación para todos" />

    <!-- ───────── Cómo funciona ───────── -->
    <section id="proceso" class="seccion">
      <div reveal class="sec-head centro">
        <span class="eyebrow">Cómo funciona</span>
        <h2>Empieza en tres pasos</h2>
      </div>
      <div class="pasos">
        @for (p of pasos; track p.t; let i = $index) {
          <article reveal class="paso">
            <span class="p-num">{{ i + 1 }}</span>
            <h3>{{ p.t }}</h3>
            <p>{{ p.d }}</p>
          </article>
        }
      </div>
    </section>

    <!-- ───────── Preguntas frecuentes ───────── -->
    <section id="faq" class="seccion estrecha">
      <div reveal class="sec-head centro">
        <span class="eyebrow">Preguntas frecuentes</span>
        <h2>Resolvemos tus dudas</h2>
      </div>
      <div reveal class="faq">
        @for (f of faq; track f.q) {
          <details>
            <summary><span>{{ f.q }}</span><app-ico n="chevron" [size]="18" /></summary>
            <p>{{ f.a }}</p>
          </details>
        }
      </div>
    </section>

    <!-- ───────── Banda final ───────── -->
    <section class="banda">
      <div reveal class="wrap banda-in">
        <div>
          <h2>Empieza a cotizar con tu equipo</h2>
          <p>Elige tu paquete y recibe tu acceso por correo en minutos.</p>
        </div>
        <div class="banda-cta">
          @if (hayPlanes()) {
            <button type="button" class="btn brand lg" (click)="ir('planes')">Ver paquetes <app-ico n="right" [size]="18" /></button>
          }
          @if (ctaGeneral(); as url) {
            <a class="btn ghost lg" [href]="url" target="_blank" rel="noopener">Hablar con ventas</a>
          }
        </div>
      </div>
    </section>

    <!-- Barra del pedido: Suscripción y Servicios por separado, con total -->
    @if (carrito.cantidad() > 0) {
      <div class="barra" role="region" aria-label="Tu pedido">
        <div class="b-info">
          <app-ico n="cart" [size]="18" />
          <span class="b-lineas">
            @if (nPlanes() > 0) {
              <span>Suscripción <b>{{ soles(totalSuscripcion()) }}</b> {{ periodo() === 'anual' ? '/ año' : '/ mes' }}</span>
            }
            @if (carrito.servicios().length > 0) {
              <span>Servicios <b>{{ soles(totalServicios()) }}</b> pago único</span>
            }
          </span>
          <i></i>
          <span class="b-total">Hoy pagas <b>{{ soles(totalEstimado()) }}</b></span>
        </div>
        <div class="b-acc">
          <button type="button" class="btn ghost sm" (click)="carrito.vaciar()">Vaciar</button>
          <a class="btn brand sm" routerLink="/comprar">Continuar <app-ico n="right" [size]="16" /></a>
        </div>
      </div>
    }

    <footer class="pie">
      <div class="wrap pie-in">
        <div class="pie-marca"><img class="logo-img" [src]="logo" [alt]="nombre()" /></div>
        <nav class="pie-links">
          <a href="/terminos">Términos y condiciones</a>
          <a href="/privacidad">Privacidad</a>
        </nav>
        <span class="pie-contacto">
          @if (cfg('contacto_correo')) { {{ cfg('contacto_correo') }} }
          @if (cfg('contacto_whatsapp')) { · WhatsApp +{{ cfg('contacto_whatsapp') }} }
        </span>
      </div>
    </footer>
    <app-whatsapp-flotante />

    <!-- Botones flotantes -->
    <div class="fabs">
      <button type="button" class="fab up" [class.show]="fab()" (click)="arriba()" aria-label="Volver arriba">
        <app-ico n="up" [size]="20" />
      </button>

    </div>

    <!-- Imagen de la cinta -->
    <ng-template #tira let-t>
      <div class="tira">
        @if (t.src) { <img [src]="t.src" [alt]="t.label || 'Producto'" referrerpolicy="no-referrer" decoding="async" /> } @else { <app-ico [n]="t.ico" [size]="52" /> }
        @if (t.label) { <span>{{ t.label }}</span> }
      </div>
    </ng-template>

    <!-- Fila de servicio (lista compacta dentro del detalle) -->
    <ng-template #filaServ let-s>
      <div class="fs">
        <div class="fs-txt">
          <b>{{ s.nombre }}</b>
          @if (s.descripcion) { <p>{{ s.descripcion }}</p> }
          @if (s.entregables.length) {
            <ul class="fs-ent">
              @for (e of s.entregables; track $index) { <li>{{ e }}</li> }
            </ul>
          }
        </div>
        <span class="pr">{{ s.precio === null ? 'A cotizar' : 'Desde ' + soles(s.precio) }}</span>
      </div>
    </ng-template>

    <!-- Tarjeta de servicio -->
    <ng-template #tarjetaServ let-s>
      <article reveal class="serv">
        <h4>{{ s.nombre }}</h4>
        @if (s.descripcion) { <p class="desc">{{ s.descripcion }}</p> }
        <ul>
          @for (e of s.entregables; track $index) { <li>{{ e }}</li> }
        </ul>
        <div class="serv-pie">
          <span class="pr">{{ s.precio === null ? 'A cotizar' : 'Desde ' + soles(s.precio) }}</span>
          @if (s.precio !== null) {
            <button type="button" class="btn sm" [class.primary]="carrito.servicios().includes(s.id)"
                    [class.out]="!carrito.servicios().includes(s.id)" (click)="carrito.alternarServicio(s.id)">
              @if (carrito.servicios().includes(s.id)) { <app-ico n="check" [size]="15" /> Agregado } @else { Agregar }
            </button>
          } @else {
            <a class="btn primary sm" routerLink="/solicitar" [queryParams]="{ servicio: s.id }">Solicitar cotización</a>
          }
        </div>
      </article>
    </ng-template>

    <!-- Tabla comparativa (se reutiliza por paquete y para combos) -->
    <ng-template #tabla let-lista>
      <div reveal class="tabla-wrap">
        <table class="comp">
          <thead>
            <tr>
              <th>Beneficios</th>
              @for (p of lista; track p.id) { <th>{{ p.nombre }}</th> }
            </tr>
          </thead>
          <tbody>
            @for (b of beneficios(); track b.id) {
              <tr>
                <td>{{ b.nombre }}</td>
                @for (p of lista; track p.id) {
                  <td>
                    @if (!valor(p, b)) {
                      <span class="no">—</span>
                    } @else if (b.tipo === 'check') {
                      <span class="ok"><app-ico n="check" [size]="14" /></span>
                    } @else {
                      {{ valor(p, b) }}
                    }
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
    </ng-template>
  `,
})
export class InicioPage implements OnInit, OnDestroy {
  private readonly api: PublicoService = inject(PublicoService);
  private readonly rt: PublicoRealtimeService = inject(PublicoRealtimeService);
  private readonly destroyRef: DestroyRef = inject(DestroyRef);

  readonly datos = signal<CatalogoPub | null>(null);
  readonly error = signal<string>('');
  readonly carrito: CarritoService = inject(CarritoService);
  readonly tipo = this.carrito.tipo;
  readonly periodo = this.carrito.periodo;
  readonly sel = signal<string>('');

  readonly totalEstimado = computed<number>(() => {
    const d = this.datos();
    return d ? this.carrito.resumen(d).total : 0;
  });
  /** Suma de los servicios agregados (pago único). */
  readonly totalServicios = computed<number>(() => {
    const ids = new Set(this.carrito.servicios());
    return this.servicios()
      .filter((s) => ids.has(s.id) && s.precio !== null)
      .reduce((a, s) => a + (s.precio as number), 0);
  });
  /** El resto del total del carrito es la suscripción. */
  readonly totalSuscripcion = computed<number>(() => Math.max(0, this.totalEstimado() - this.totalServicios()));

  readonly popular: string = POPULAR;

  readonly logo: string = LOGO;
  /** Cada cinta repite su lista dos veces para que el bucle no tenga corte. */
  readonly cintaA: Tira[] = [...CINTA_A, ...CINTA_A];
  readonly cintaB: Tira[] = [...CINTA_B, ...CINTA_B];
  readonly modosDef: { concepto: ModoPlan; label: string; desc: string }[] = [
    { concepto: 'ver', label: 'Solo visualizar', desc: 'Buscas y revisas contrataciones y sus documentos.' },
    { concepto: 'cotizar', label: 'Visualizar y cotizar', desc: 'Además las asignas y gestionas con tu equipo hasta cotizar.' },
  ];

  /** Solo UI */
  readonly scrolled = signal<boolean>(false);
  readonly fab = signal<boolean>(false);
  readonly menu = signal<boolean>(false);

  /** Carrusel móvil */
  readonly movil = signal<boolean>(false);
  readonly idx = signal<number>(0);
  /** Selección por paquete (solo plan y modalidad) y aviso cuando algo sale del pedido por falta de precio */
  readonly estados = signal<Record<string, EstadoPaq>>({});
  readonly avisoPrecio = signal<string>('');
  private mq?: MediaQueryList;
  private readonly onMq = (e: MediaQueryListEvent): void => { this.movil.set(e.matches); this.idx.set(0); };

  readonly ventajas = [
    { i: 'search', t: 'Contrataciones al día', d: 'Busca y filtra contrataciones del Estado con sus fechas y documentos, actualizadas automáticamente.' },
    { i: 'users', t: 'Cotiza en equipo', d: 'Asigna cada contratación a un compañero y sigue su estado hasta cotizarla.' },
    { i: 'bolt', t: 'Avisos en tiempo real', d: 'Cada asignación le llega a quien corresponde al instante, sin recargar la página.' },
    { i: 'shield', t: 'Accesos controlados', d: 'Cada usuario ve solo los módulos y acciones que le habilitas.' },
  ];

  readonly pasos = [
    { t: 'Elige tu paquete', d: 'Selecciona uno o varios paquetes, la modalidad y el periodo. Verás el total antes de pagar.' },
    { t: 'Recibe tu acceso', d: 'Al confirmarse el pago te enviamos un correo con un enlace seguro para crear tu clave.' },
    { t: 'Cotiza con tu equipo', d: 'Ingresa, revisa las contrataciones y asígnalas a tu equipo para cotizarlas a tiempo.' },
  ];

  readonly faq = [
    { q: '¿Puedo contratar más de un paquete?', a: 'Sí. Puedes elegir varios paquetes, planes y servicios en un mismo pedido y pagarlos en un solo cobro. Todo el pedido comparte el mismo tipo de cuenta (Persona o Empresa) y el mismo periodo de pago.' },
    { q: '¿Qué diferencia hay entre "Solo visualizar" y "Visualizar y cotizar"?', a: 'Con "Solo visualizar" puedes buscar y revisar contrataciones y sus documentos. Con "Visualizar y cotizar" además puedes asignarlas y gestionarlas con tu equipo.' },
    { q: '¿Qué son los servicios y se pagan aparte?', a: 'Son ayudas adicionales con su propio precio. Se agregan al pedido de forma opcional y no forman parte de la suscripción.' },
    { q: '¿Cómo recibo mi acceso?', a: 'Al confirmarse el pago te enviamos un correo con un enlace de un solo uso para crear tu clave. Tu usuario es el correo que registraste.' },
    { q: '¿Puedo agregar usuarios a mi empresa?', a: 'Sí. Cada plan para empresas incluye una cantidad de usuarios y puedes sumar usuarios adicionales cuando los necesites.' },
    { q: '¿Puedo mejorar o renovar mi plan después?', a: 'Sí. Desde "Mi cuenta" puedes renovar, pasar de visualizar a cotizar, agregar paquetes, servicios o usuarios.' },
    { q: '¿Es seguro el pago?', a: 'Los datos de tu tarjeta los procesa el proveedor de pagos y nunca pasan por nuestros servidores.' },
  ];

  readonly planes = computed<PlanPub[]>(() => this.datos()?.planes ?? []);
  readonly beneficios = computed<BeneficioPub[]>(() => this.datos()?.beneficios ?? []);
  readonly servicios = computed<ServicioPub[]>(() => this.datos()?.servicios ?? []);
  readonly nombre = computed<string>(() => this.cfg('sitio_nombre') || 'COTI');
  readonly inicial = computed<string>(() => this.nombre().charAt(0).toUpperCase());

  /** Los 3 paquetes; solo se muestran los que tienen algo en venta. */
  readonly paquetes = computed<Paquete[]>(() => {
    const base: Paquete[] = BASE.map((b) => ({
      ...b,
      nombre: this.cfg(`paq_${b.id}_nombre`) || b.nombre,
      desc: this.cfg(`paq_${b.id}_desc`) || b.desc,
      planes: this.planes().filter((p) => p.modulos.length === 1 && p.modulos[0] === b.id),
      servicios: this.servicios().filter((s) => s.modulo === b.id),
    })).filter((p) => p.planes.length || p.servicios.length);
    const cb = this.combos();
    if (!cb.length) return base;
    return [...base, {
      id: 'combos',
      nombre: this.cfg('paq_combos_nombre') || 'Combos',
      desc: this.cfg('paq_combos_desc') || 'Varios módulos en un solo plan',
      icono: 'layers',
      planes: cb,
      servicios: [],
    }];
  });

  /** Paquete abierto en el detalle: el elegido, si no el popular, si no el primero. */
  readonly actual = computed<Paquete | null>(() =>
    this.paquetes().find((p) => p.id === this.sel())
    ?? this.paquetes().find((p) => p.id === this.popular)
    ?? this.paquetes()[0]
    ?? null);

  /** Planes que habilitan 2 o más módulos. */
  readonly combos = computed<PlanPub[]>(() => this.planes().filter((p) => p.modulos.length > 1));
  /** Servicios que no pertenecen a ningún paquete. */
  readonly generales = computed<ServicioPub[]>(() => this.servicios().filter((s) => !s.modulo));
  readonly hayPlanes = computed<boolean>(() => this.paquetes().length > 0 || this.combos().length > 0);

  /** En celular el paquete popular va primero; el resto se desliza. */
  readonly paquetesVista = computed<Paquete[]>(() => {
    const l = this.paquetes();
    if (!this.movil()) return l;
    const pop = l.find((p) => p.id === this.popular);
    return pop ? [pop, ...l.filter((p) => p !== pop)] : l;
  });

  /** Mayor ahorro (%) del pago anual frente al mensual para el tipo de cuenta elegido (etiqueta del selector). */
  readonly ahorroMax = computed<number>(() => {
    let max = 0;
    for (const p of this.planes()) {
      for (const concepto of ['ver', 'cotizar']) {
        const m = this.monto(p, concepto, 'mensual');
        const a = this.monto(p, concepto, 'anual');
        if (m !== null && a !== null && m > 0 && a < m * 12) {
          max = Math.max(max, Math.round((1 - a / (m * 12)) * 100));
        }
      }
    }
    return max;
  });

  ngOnInit(): void {
    if (typeof window !== 'undefined' && window.matchMedia) {
      this.mq = window.matchMedia('(max-width: 720px)');
      this.movil.set(this.mq.matches);
      this.mq.addEventListener('change', this.onMq);
    }
    this.cargarCatalogo();
    // Tiempo real: planes, precios, beneficios, servicios y textos cambian solos en la portada
    this.rt.iniciar();
    this.rt.cambios('catalogo').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.cargarCatalogo());
  }

  ngOnDestroy(): void {
    this.mq?.removeEventListener('change', this.onMq);
    this.rt.detener();
  }

  private cargarCatalogo(): void {
    this.api.catalogo().subscribe({
      next: (d) => { this.datos.set(d); this.error.set(''); },
      error: () => this.error.set('No pudimos cargar la información. Intenta de nuevo en unos minutos.'),
    });
  }

  onScroll(): void {
    const y = window.scrollY;
    this.scrolled.set(y > 24);
    this.fab.set(y > 600);
  }

  arriba(): void {
    this.menu.set(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  cfg(k: string): string { return this.datos()?.config[k] ?? ''; }

  ir(id: string): void {
    this.menu.set(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  }

  /** Abre el detalle del paquete y baja hasta él. */
  elegir(id: string): void {
    this.sel.set(id);
    setTimeout(() => this.ir('detalle'), 60);
  }

  /** Marca el punto del paquete que está visible en el carrusel. */
  onCarrusel(el: HTMLElement): void {
    const centro = el.scrollLeft + el.clientWidth / 2;
    let mejor = 0;
    let dist = Infinity;
    Array.from(el.children).forEach((c, i) => {
      const h = c as HTMLElement;
      const d = Math.abs(h.offsetLeft + h.offsetWidth / 2 - centro);
      if (d < dist) { dist = d; mejor = i; }
    });
    if (mejor !== this.idx()) this.idx.set(mejor);
  }

  irA(el: HTMLElement, i: number): void {
    (el.children[i] as HTMLElement | undefined)?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
  }

  grupos(items: ServicioPub[]): { categoria: string; items: ServicioPub[] }[] {
    const mapa = new Map<string, ServicioPub[]>();
    for (const s of items) mapa.set(s.categoria, [...(mapa.get(s.categoria) ?? []), s]);
    return [...mapa].map(([categoria, lista]) => ({ categoria, items: lista }));
  }

  soles(n: number): string {
    return 'S/ ' + n.toLocaleString('es-PE', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }

  private monto(p: PlanPub, concepto: string, periodo: string, tipo: string = this.tipo()): number | null {
    const f = p.precios.find((x) => x.tipo_cuenta === tipo && x.concepto === concepto && x.periodo === periodo);
    return f ? f.monto : null;
  }

  /** Texto "Persona con pago mensual" / "Empresa con pago anual" para avisos. */
  combTxt(): string {
    const quien = this.tipo() === 'empresa' ? 'Empresa' : 'Persona';
    const cuando = this.periodo() === 'anual' ? 'pago anual' : 'pago mensual';
    return `${quien} con ${cuando}`;
  }

  modoLabel(m: ModoPlan | null): string { return this.modosDef.find((d) => d.concepto === m)?.label ?? ''; }

  /** Planes (y modalidad) que hay hoy en el pedido. Los servicios no cuentan. */
  private planesEnPedido(): { plan: PlanPub; modo: ModoPlan }[] {
    const out: { plan: PlanPub; modo: ModoPlan }[] = [];
    for (const pl of this.planes()) {
      for (const m of this.modosDef) {
        if (this.carrito.enCarrito(pl.id, m.concepto)) out.push({ plan: pl, modo: m.concepto });
      }
    }
    return out;
  }

  /** Cantidad de planes (suscripciones) en el pedido. */
  nPlanes(): number { return this.planesEnPedido().length; }

  /** Plan de este paquete que está en el pedido (null si no hay). */
  enPedido(p: Paquete): { plan: PlanPub; modo: ModoPlan } | null {
    const ids = new Set(p.planes.map((x) => x.id));
    return this.planesEnPedido().find((i) => ids.has(i.plan.id)) ?? null;
  }

  destacado(p: PlanPub): boolean { return !!(p as unknown as { destacado?: boolean }).destacado; }
  sub(p: PlanPub): string { return (p as unknown as { subtitulo?: string }).subtitulo ?? ''; }

  /** Selección de un paquete: solo plan y modalidad. */
  st(id: string): EstadoPaq {
    const e = this.estados()[id];
    if (e) return e;
    const p = this.paquetes().find((x) => x.id === id);
    const it = p ? this.enPedido(p) : null;
    return it ? { plan: it.plan.id, modo: it.modo } : ESTADO_INICIAL;
  }

  /** Cambia plan o modalidad. Si el paquete ya está en el pedido, el pedido se actualiza solo. */
  setSt(id: string, parcial: Partial<EstadoPaq>): void {
    const actual = this.st(id);
    this.estados.update((e) => ({ ...e, [id]: { ...actual, ...parcial } }));
    this.avisoPrecio.set('');
    const p = this.paquetes().find((x) => x.id === id);
    if (p && this.enPedido(p)) this.aplicar(p);
  }

  /** Plan elegido del paquete: el marcado, si no el recomendado con precio, si no el primero con precio. */
  planSel(p: Paquete): PlanPub | null {
    if (!p.planes.length) return null;
    const s = this.st(p.id);
    const elegido = p.planes.find((x) => x.id === s.plan);
    if (elegido) return elegido;
    return p.planes.find((x) => this.destacado(x) && x.precios.length)
      ?? p.planes.find((x) => x.precios.length)
      ?? p.planes[0];
  }

  /** Precio de una modalidad para el plan elegido, con el tipo de cuenta y periodo de TODO el pedido. */
  precioCard(p: Paquete, concepto: string): PrecioCard | null {
    const u = this.planSel(p);
    if (!u) return null;
    const m = this.monto(u, concepto, this.periodo(), this.tipo());
    if (m === null) return null;
    const anual = this.periodo() === 'anual';
    return {
      monto: m,
      unidad: anual ? '/ año' : '/ mes',
      equiv: anual ? `≈ ${this.soles(m / 12)} al mes` : '',
    };
  }

  /** Modalidad que el cliente quiere (con precio vigente). Solo es selección interna. */
  private modoQuerido(p: Paquete): ModoPlan | null {
    const want = this.st(p.id).modo;
    return want && this.precioCard(p, want) ? want : null;
  }

  /** Modalidad marcada = la que realmente está en el pedido. Si vacías el carrito, se desmarca sola. */
  modoEf(p: Paquete): ModoPlan | null {
    const m = this.modoQuerido(p);
    const it = this.enPedido(p);
    return m && it && it.modo === m && it.plan.id === this.planSel(p)?.id ? m : null;
  }

  /** Un click agrega la modalidad al pedido; otro click sobre la misma la quita. */
  alternarModo(p: Paquete, concepto: ModoPlan): void {
    const actual = this.st(p.id);
    if (this.modoEf(p) === concepto) {
      this.quitarDe(p);
      this.estados.update((e) => ({ ...e, [p.id]: { ...actual, modo: '' } }));
      return;
    }
    this.estados.update((e) => ({ ...e, [p.id]: { ...actual, modo: concepto } }));
    this.avisoPrecio.set('');
    this.aplicar(p);
  }

  /** ¿Alguna modalidad tiene precio para el tipo y periodo actuales? */
  hayPrecio(p: Paquete): boolean {
    return this.modosDef.some((m) => !!this.precioCard(p, m.concepto));
  }

  /** Deja en el pedido exactamente un plan y una modalidad de este paquete. */
  private aplicar(p: Paquete): void {
    const u = this.planSel(p);
    const modo = this.modoQuerido(p);
    if (!u || !modo) {
      this.quitarDe(p);
      this.avisoPrecio.set(`Quitamos ${u?.nombre ?? p.nombre} de tu pedido: no tiene precio para ${this.combTxt()}.`);
      return;
    }
    const propios = new Set(p.planes.map((x) => x.id));
    for (const i of this.planesEnPedido()) {
      if (propios.has(i.plan.id) && !(i.plan.id === u.id && i.modo === modo)) this.carrito.alternarPlan(i.plan.id, i.modo);
    }
    if (!this.carrito.enCarrito(u.id, modo)) this.carrito.alternarPlan(u.id, modo);
  }

  agregarPaquete(p: Paquete): void {
    this.avisoPrecio.set('');
    this.aplicar(p);
  }

  /** Quita del pedido el plan de este paquete (los servicios no se tocan). */
  quitarDe(p: Paquete): void {
    const propios = new Set(p.planes.map((x) => x.id));
    for (const i of this.planesEnPedido()) {
      if (propios.has(i.plan.id)) this.carrito.alternarPlan(i.plan.id, i.modo);
    }
  }

  /** Cambia tipo de cuenta y/o periodo de TODO el pedido. Quita lo que ya no tenga precio y avisa. */
  cambiarCuenta(parcial: { tipo?: Tipo; periodo?: Periodo }): void {
    if (parcial.tipo) this.carrito.tipo.set(parcial.tipo);
    if (parcial.periodo) this.carrito.periodo.set(parcial.periodo);

    const quitados: string[] = [];
    for (const i of this.planesEnPedido()) {
      if (this.monto(i.plan, i.modo, this.periodo(), this.tipo()) === null) {
        this.carrito.alternarPlan(i.plan.id, i.modo);
        quitados.push(`${i.plan.nombre} (${this.modoLabel(i.modo)})`);
      }
    }
    this.avisoPrecio.set(
      quitados.length
        ? `Quitamos de tu pedido: ${quitados.join(', ')}. No tienen precio para ${this.combTxt()}.`
        : '',
    );
  }

  /** Texto "Desde ..." para paquetes que solo tienen servicios. */
  desdePaquete(p: Paquete): string {
    let min: number | null = null;
    for (const pl of p.planes) {
      for (const f of pl.precios) {
        if (f.tipo_cuenta !== this.tipo() || f.periodo !== 'mensual') continue;
        if (f.concepto !== 'ver' && f.concepto !== 'cotizar') continue;
        if (min === null || f.monto < min) min = f.monto;
      }
    }
    if (min !== null) return `Desde ${this.soles(min)} / mes`;
    let minServ: number | null = null;
    for (const s of p.servicios) {
      if (s.precio !== null && (minServ === null || s.precio < minServ)) minServ = s.precio;
    }
    return minServ !== null ? `Desde ${this.soles(minServ)}` : 'Consulta precios';
  }

  notasEmpresa(p: PlanPub, tipo: string = this.tipo()): string[] {
    const n = [`Incluye ${p.usuarios_incluidos} ${p.usuarios_incluidos === 1 ? 'usuario' : 'usuarios'}`];
    const mensual = this.monto(p, 'usuario_extra', 'mensual', tipo);
    const anual = this.monto(p, 'usuario_extra', 'anual', tipo);
    if (mensual !== null || anual !== null) {
      const partes: string[] = [];
      if (mensual !== null) partes.push(`${this.soles(mensual)} por mes`);
      if (anual !== null) partes.push(`${this.soles(anual)} por año`);
      n.push(`Usuario adicional: ${partes.join(' · ')}`);
    }
    return n;
  }

  modulosDe(p: PlanPub): string[] { return p.modulos.map((m) => NOMBRE_MODULO[m] ?? m); }

  incluye(p: PlanPub): string[] {
    return this.beneficios()
      .filter((b) => !!p.beneficios[b.id])
      .map((b) => (b.tipo === 'check' ? b.nombre : `${b.nombre}: ${p.beneficios[b.id]}`));
  }

  /** Valor del beneficio para un plan ('' = no incluido). */
  valor(p: PlanPub, b: BeneficioPub): string { return p.beneficios[b.id] ?? ''; }

  private contacto(texto: string): string {
    const wa = this.cfg('contacto_whatsapp');
    if (wa) return `https://wa.me/${wa}?text=${encodeURIComponent(texto)}`;
    const mail = this.cfg('contacto_correo');
    if (mail) return `mailto:${mail}?subject=${encodeURIComponent('Consulta')}&body=${encodeURIComponent(texto)}`;
    return '';
  }

  ctaPlan(p: PlanPub, tipo: string = this.tipo(), periodo: string = this.periodo()): string {
    const quien = tipo === 'empresa' ? 'empresa' : 'persona natural';
    return this.contacto(`Hola, quiero contratar el ${p.nombre} (${quien}, ${periodo}).`);
  }

  /** Para los botones de contacto general. */
  ctaGeneral(): string {
    return this.contacto('Hola, quisiera más información.');
  }
}