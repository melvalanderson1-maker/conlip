import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { TiempoRealService } from '../core/tiempo-real.service';
import { CampanaComponent } from '../features/anuncios/campana.component';

import { ServiciosMenuService } from '../features/cuenta/servicios-menu.service';
import { CrmFlagService } from '../features/crm/crm.service';

const MODULOS = [
  { id: 'menor', label: 'Coti Menor' },
  { id: 'mayor', label: 'Coti Mayor' },
  { id: 'perucompras', label: 'Perú Compras' },
];
const MENU = [
  { ruta: 'contrataciones', label: 'Contrataciones', permiso: 'ver' },
  { ruta: 'capacitacion', label: 'Capacitación', permiso: 'ver' },
  { ruta: 'servicios', label: 'Servicios', permiso: 'ver' },
  { ruta: 'asignaciones', label: 'Mis asignaciones', permiso: 'cotizar' },
  { ruta: 'rnp', label: 'Integrar RNP', permiso: 'cotizar' },
];
const ROLES: Record<string, string> = {
  superadmin: 'Superadmin', admin: 'Administrador', cotizador: 'Cotizador', visualizador: 'Visualizador', asesor: 'Asesor', ejecutivo: 'Ejecutivo de ventas',
};

type Tema = 'light' | 'dark';
const CLAVE_TEMA = 'coti-tema';
/** Logo de Multilimp (el mismo archivo que usa la página de inicio). */
const LOGO = 'logo-multilimpsac.png';

interface ModItem {
  id: string; label: string; icon: string; on: boolean; badge: number; ir: () => void;
}

/** Trazos de los iconos (24x24, estilo línea). */
const GRADUACION = 'M22 10 12 5 2 10l10 5 10-5z M6 12v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5';
const CALENDARIO = 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4';
const CONTACTO = 'M3 5h18v14H3z M8 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M5 17c.5-2 2-3 3-3s2.5 1 3 3 M14 9h4 M14 13h4';
const ICONOS: Record<string, string> = {
  // Menú del módulo (panel lateral)
  contrataciones: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M9 13h6 M9 17h6',
  capacitacion: GRADUACION,
  servicios: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z',
  asignaciones: 'M9 4h6v3H9z M7 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-1 M9 14l2 2 4-4',
  rnp: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4',
  usuarios: 'M16 20v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M20 20v-1a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8',
  // Módulos (header superior)
  crm: CONTACTO,
  agenda: CALENDARIO,
  menor: 'M3 12V4h8l10 10-8 8z M7.5 8h.01',
  mayor: 'M12 2 2 7l10 5 10-5z M2 12l10 5 10-5 M2 17l10 5 10-5',
  perucompras: 'M4 9l1-5h14l1 5 M4 9a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 M5 12v8h14v-8 M10 20v-5h4v5',
  admin: 'M4 6h10 M18 6h2 M4 12h4 M12 12h8 M4 18h12 M20 18h0 M14 4v4 M8 10v4 M16 16v4',
  plataforma: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M3 12h18 M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z',
  catalogo: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z M4 19.5V22h16',
  pedidos: 'M3 4h2l2.4 11h10.2l2-8H6 M9 20h.01 M17 20h.01',
  cursos: GRADUACION,
  anuncios: 'M3 11v3a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z M15 9a4 4 0 0 1 0 6 M18 6.5a8 8 0 0 1 0 11',
  legal: 'M12 3v18 M5 21h14 M5 7h14 M5 7l-3 7a3 3 0 0 0 6 0z M19 7l-3 7a3 3 0 0 0 6 0z',
  avisos: 'M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8 M10.3 20a2 2 0 0 0 3.4 0',
  ventas: 'M3 17l6-6 4 4 8-8 M15 7h6v6',
  // Utilidades de interfaz
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  cerrar: 'M6 6l12 12 M18 6 6 18',
  sol: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4',
  luna: 'M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z',
  chevron: 'm6 9 6 6 6-6',
  salir: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9',
  usuario: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  candado: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4',
};
const ICONO_DEFECTO = ICONOS['servicios'];

@Component({
  selector: 'app-ico',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path [attr.d]="d()" />
    </svg>`,
  styles: [`:host { display: inline-flex; flex: none; } svg { display: block; }`],
})
export class IcoComponent {
  readonly name = input.required<string>();
  readonly size = input(20);
  readonly d = computed<string>(() => ICONOS[this.name()] ?? ICONO_DEFECTO);
}

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, CampanaComponent, IcoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.data-theme]': 'tema()',
    '(document:click)': 'menuUser.set(false)',
    '(document:keydown.escape)': 'cerrarTodo()',
  },
  template: `
    <div class="velo" [class.on]="drawer()" (click)="drawer.set(false)" aria-hidden="true"></div>

    <!-- ================= HEADER SUPERIOR: marca + módulos + acciones ================= -->
    <header class="top">
      @if (hayPanel()) {
        <button type="button" class="ibtn burger" (click)="alternarDrawer($event)" aria-label="Abrir menú"
                aria-controls="lateral" [attr.aria-expanded]="drawer()">
          <app-ico name="menu" [size]="20" />
        </button>
      }
      <div class="brand">
        <img class="logo-img" [src]="logo" alt="Multilimp" />
      </div>

      <nav class="mods" aria-label="Módulos">
        @for (m of modulosNav(); track m.id) {
          <button type="button" class="mod" [class.on]="m.on" [attr.aria-current]="m.on ? 'page' : null" (click)="m.ir()">
            <app-ico [name]="m.icon" [size]="17" />
            <span>{{ m.label }}</span>
            @if (m.badge > 0) { <span class="num">{{ m.badge > 99 ? '99+' : m.badge }}</span> }
          </button>
        }
      </nav>

      <div class="acciones">
        <app-campana />

        <button type="button" class="ibtn" (click)="alternarTema()"
                [attr.aria-label]="tema() === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'"
                [attr.title]="tema() === 'dark' ? 'Tema claro' : 'Tema oscuro'">
          <app-ico [name]="tema() === 'dark' ? 'sol' : 'luna'" [size]="19" />
        </button>

        <div class="um">
          <button type="button" class="ubtn" (click)="alternarMenuUser($event)" aria-haspopup="menu" [attr.aria-expanded]="menuUser()">
            <span class="avatar">{{ inicial() }}</span>
            <span class="u-txt"><b>{{ nombreUsuario() }}</b><small>{{ rolNombre() }}</small></span>
            <app-ico name="chevron" [size]="16" />
          </button>
          @if (menuUser()) {
            <div class="pop" role="menu">
              <div class="pop-h">
                <span class="avatar lg">{{ inicial() }}</span>
                <div><b>{{ nombreUsuario() }}</b><small>{{ rolNombre() }}</small></div>
              </div>
              @if (auth.esTitular()) {
                <button type="button" class="mi" role="menuitem" [class.act]="enCuenta()" (click)="irCuenta()">
                  <app-ico name="usuario" [size]="17" /> Mi cuenta
                </button>
              }
              <button type="button" class="mi" role="menuitem" [class.act]="enSeguridad()" (click)="irSeguridad()">
                <app-ico name="candado" [size]="17" /> Seguridad
              </button>
              <button type="button" class="mi salir" role="menuitem" (click)="salir()">
                <app-ico name="salir" [size]="17" /> Salir
              </button>
            </div>
          }
        </div>
      </div>
    </header>

    <!-- ================= CUERPO: panel lateral + contenido ================= -->
    <div class="cuerpo">
      @if (hayPanel()) {
        <aside class="lateral" id="lateral" [class.abierto]="drawer()" [attr.aria-label]="panelTitulo()">
          <div class="ph-m">
            <button type="button" class="ibtn cerrar" (click)="drawer.set(false)" aria-label="Cerrar menú">
              <app-ico name="cerrar" [size]="18" />
            </button>
          </div>

          <nav class="pl">
            @if (enAdmin()) {
              <p class="grupo">Gestión</p>
              <a routerLink="/admin/usuarios" routerLinkActive="on" ariaCurrentWhenActive="page">
                <span class="chip"><app-ico name="usuarios" [size]="16" /></span>
                <span class="lbl">Usuarios</span>
              </a>
            } @else {
              <p class="grupo">Menú</p>
              @for (i of menuModulo(); track i.ruta) {
                @if (i.bloqueado) {
                  <a class="bloq" [routerLink]="auth.esTitular() ? ['/cuenta'] : null"
                     [attr.title]="'Requiere el modo Visualizar y cotizar. ' + (auth.esTitular() ? 'Mejora tu plan en Mi cuenta.' : 'Pídeselo al administrador de tu cuenta.')">
                    <span class="chip"><app-ico [name]="i.ruta" [size]="16" /></span>
                    <span class="lbl">{{ i.label }}</span>
                    <app-ico name="candado" [size]="14" />
                  </a>
                } @else {
                  <a [routerLink]="['/', modulo(), i.ruta]" routerLinkActive="on" ariaCurrentWhenActive="page">
                    <span class="chip"><app-ico [name]="i.ruta" [size]="16" /></span>
                    <span class="lbl">{{ i.label }}</span>
                    @if (i.ruta === 'asignaciones' && modulo() === 'menor' && rt.sinVer() > 0) {
                      <span class="num">{{ rt.sinVer() > 99 ? '99+' : rt.sinVer() }}</span>
                    }
                  </a>
                }
              }
            }
          </nav>
        </aside>
      }
      <section class="contenido" id="contenido"><router-outlet /></section>
    </div>

    <div class="toasts" aria-live="polite">
      @for (t of rt.toasts(); track t.id) {
        <button type="button" class="toast" (click)="abrirAsignaciones(t.id)">
          <b>Nueva asignación</b>
          <span>{{ t.texto }}</span>
        </button>
      }
    </div>
  `,
  styles: [`
    /* ---------- Tema claro (por defecto) ---------- */
    :host {
      --verde: #06b86a; --verde-2: #048a50; --verde-3: #036b3d; --menta: #e5f8ee;
      --navy: #1b2438; --navy-2: #243049; --navy-3: #111a2c; --ambar: #f5a524;
      --bg: #f3f7f5; --surface: #ffffff; --panel: #fbfdfc;
      --line: #dde5e1; --text: #1b2438; --muted: #6b7589;
      --chip: #e2e9e5; --sel: #ffffff; --hover: rgb(27 36 56 / .06);
      --mod-on-bg: #1b2438; --mod-on-fg: #ffffff;
      --accent: #06b86a; --accent-ink: #036b3d; --accent-soft: #e5f8ee;
      --sombra: 0 2px 8px -2px rgb(27 36 56 / .18); --sombra-pop: 0 18px 40px -12px rgb(17 26 44 / .35);
      --danger: #b91c1c; --danger-soft: #fef2f2;
      display: block; min-height: 100vh; min-height: 100dvh; background: var(--bg); color: var(--text);
      font-family: 'DM Sans', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif;
      transition: background-color .2s, color .2s;
    }
    /* ---------- Tema oscuro ---------- */
    :host([data-theme='dark']) {
      --bg: #0d1524; --surface: #1b2438; --panel: #151e32;
      --line: #2a3550; --text: #e8edf5; --muted: #95a2ba;
      --chip: #243049; --sel: #243049; --hover: rgb(255 255 255 / .07);
      --mod-on-bg: #06b86a; --mod-on-fg: #ffffff;
      --accent: #06b86a; --accent-ink: #5fe3a8; --accent-soft: rgb(6 184 106 / .16);
      --sombra: 0 2px 10px -2px rgb(0 0 0 / .55); --sombra-pop: 0 18px 44px -10px rgb(0 0 0 / .65);
      --danger: #fca5a5; --danger-soft: rgb(239 68 68 / .14);
    }
    * { box-sizing: border-box; }
    :focus-visible { outline: 3px solid rgb(6 184 106 / .45); outline-offset: 2px; }
    button { font-family: inherit; }

    /* ---------- Header superior ---------- */
    .top { position: sticky; top: 0; z-index: 50; height: 62px; display: flex; align-items: center; gap: 16px; padding: 0 20px;
      background: var(--surface); border-bottom: 1px solid var(--line); transition: background-color .2s; }
    .brand { display: flex; align-items: center; gap: 10px; flex: none; font-size: 1.1rem; }
    .logo-img { display: block; height: 40px; width: auto; max-width: 180px; object-fit: contain;
      filter: brightness(0) saturate(100%) invert(11%) sepia(14%) saturate(1663%) hue-rotate(184deg) brightness(95%) contrast(92%); }
    :host([data-theme='dark']) .logo-img { filter: none; }

    .mods { flex: 1; min-width: 0; display: flex; align-items: center; gap: 4px; padding: 6px 12px; overflow-x: auto; overscroll-behavior-x: contain;
      scrollbar-width: thin; scrollbar-color: var(--line) transparent;
      -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 12px, #000 calc(100% - 12px), transparent 100%);
      mask-image: linear-gradient(90deg, transparent 0, #000 12px, #000 calc(100% - 12px), transparent 100%); }
    .mods::-webkit-scrollbar { height: 4px; }
    .mods::-webkit-scrollbar-thumb { background: var(--line); border-radius: 4px; }
    .mod { display: inline-flex; align-items: center; gap: 8px; height: 38px; padding: 0 14px; flex: none; border: 0; border-radius: 999px;
      background: transparent; color: var(--muted); font-size: .9rem; font-weight: 500; white-space: nowrap; cursor: pointer;
      transition: background .15s, color .15s; }
    .mod:hover { background: var(--hover); color: var(--text); }
    .mod.on { background: var(--mod-on-bg); color: var(--mod-on-fg); font-weight: 600; }
    .num { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px;
      background: var(--ambar); color: var(--navy-3); font-size: .7rem; font-weight: 700; line-height: 1; }

    .acciones { display: flex; align-items: center; gap: 8px; flex: none; }
    .ibtn { display: inline-grid; place-items: center; width: 40px; height: 40px; flex: none; border-radius: 12px; border: 1px solid var(--line);
      background: var(--surface); color: var(--text); cursor: pointer; transition: background .15s; }
    .ibtn:hover { background: var(--hover); }
    .burger, .cerrar { display: none; }

    .um { position: relative; }
    .ubtn { display: flex; align-items: center; gap: 10px; height: 44px; padding: 0 10px 0 5px; border-radius: 14px; border: 1px solid var(--line);
      background: var(--surface); color: var(--text); cursor: pointer; transition: background .15s; }
    .ubtn:hover { background: var(--hover); }
    .avatar { display: grid; place-items: center; width: 34px; height: 34px; flex: none; border-radius: 50%; color: #fff; font-weight: 700; font-size: .9rem;
      background: linear-gradient(135deg, var(--verde), var(--verde-3)); }
    .avatar.lg { width: 42px; height: 42px; font-size: 1.05rem; }
    .u-txt { display: flex; flex-direction: column; align-items: flex-start; line-height: 1.2; min-width: 0; text-align: left; }
    .u-txt b { max-width: 150px; font-size: .86rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .u-txt small { font-size: .72rem; color: var(--accent-ink); font-weight: 600; }

    .pop { position: absolute; right: 0; top: calc(100% + 8px); z-index: 80; width: 264px; max-width: calc(100vw - 24px); padding: 8px;
      border: 1px solid var(--line); border-radius: 16px; background: var(--surface); box-shadow: var(--sombra-pop); animation: pop .16s ease-out; }
    .pop-h { display: flex; align-items: center; gap: 12px; padding: 8px 8px 12px; margin-bottom: 6px; border-bottom: 1px solid var(--line); min-width: 0; }
    .pop-h div { display: flex; flex-direction: column; min-width: 0; }
    .pop-h b { font-size: .92rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pop-h small { font-size: .76rem; color: var(--accent-ink); font-weight: 600; }
    .mi { display: flex; align-items: center; gap: 12px; width: 100%; height: 42px; padding: 0 10px; border: 0; border-radius: 10px; background: transparent;
      color: var(--text); font-size: .9rem; font-weight: 500; cursor: pointer; text-align: left; }
    .mi:hover, .mi.act { background: var(--accent-soft); color: var(--accent-ink); }
    .mi.salir { color: var(--danger); margin-top: 4px; }
    .mi.salir:hover { background: var(--danger-soft); color: var(--danger); }
    @keyframes pop { from { opacity: 0; transform: translateY(-6px) scale(.98); } }

    /* ---------- Cuerpo + panel lateral ---------- */
    .cuerpo { display: flex; align-items: flex-start; }
    .lateral { position: sticky; top: 62px; width: 256px; flex: none; display: flex; flex-direction: column;
      height: calc(100vh - 62px); height: calc(100dvh - 62px); background: var(--panel); border-right: 1px solid var(--line); }
    .ph-m { display: none; }
    .pl { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; padding: 18px 10px 18px; overscroll-behavior: contain; }
    .grupo { margin: 4px 10px 8px; font-size: .74rem; font-weight: 600; letter-spacing: .02em; color: var(--muted); }
    .pl a { display: flex; align-items: center; gap: 12px; min-height: 42px; padding: 0 10px; border-radius: 12px; color: var(--text);
      text-decoration: none; font-size: .93rem; font-weight: 500; transition: background .15s, box-shadow .15s; }
    .pl a .lbl { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chip { display: grid; place-items: center; width: 28px; height: 28px; flex: none; border-radius: 8px; background: var(--chip);
      color: var(--muted); transition: background .15s, color .15s; }
    .pl a:hover { background: var(--hover); }
    .pl a.on { background: var(--sel); font-weight: 700; box-shadow: var(--sombra); }
    .pl a.on .chip { background: var(--accent); color: #fff; }
    .pl a.bloq { color: var(--muted); cursor: default; opacity: .8; }
    .pl a.bloq[href] { cursor: pointer; }

    .contenido { flex: 1; min-width: 0; }
    .velo { display: none; }

    /* ---------- Toasts ---------- */
    .toasts { position: fixed; right: 16px; bottom: 16px; z-index: 90; display: flex; flex-direction: column; gap: 8px; }
    .toast { display: flex; flex-direction: column; gap: 2px; min-width: 260px; max-width: 360px; padding: 12px 16px; text-align: left;
      border: 1px solid var(--line); border-left: 4px solid var(--verde); border-radius: 12px; background: var(--surface); color: var(--text); font: inherit; cursor: pointer;
      box-shadow: var(--sombra-pop); animation: entra .25s cubic-bezier(.2, .8, .2, 1); }
    .toast span { font-size: .85rem; color: var(--muted); }
    @keyframes entra { from { transform: translateY(12px); opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }

    /* ---------- Monitores grandes ---------- */
    @media (min-width: 1600px) { .top { padding: 0 28px; } .lateral { width: 280px; } }

    /* ---------- Laptop ---------- */
    @media (max-width: 1180px) {
      .u-txt, .ubtn app-ico { display: none; }
      .ubtn { padding: 0 4px; }
      .lateral { width: 232px; }
    }

    /* ---------- Tablet y móvil: header en 2 filas + panel como cajón ---------- */
    @media (max-width: 900px) {
      .top { height: auto; flex-wrap: wrap; padding: 8px 12px 0; gap: 8px 10px; }
      .brand { order: 1; }
      .acciones { order: 2; margin-left: auto; }
      .mods { order: 3; flex: 1 0 100%; padding: 6px 4px 8px; margin: 0 -4px; }
      .burger { display: inline-grid; order: 0; }

      .lateral { position: fixed; z-index: 60; top: 0; left: 0; bottom: 0; height: auto; width: min(300px, 88vw);
        transform: translateX(-102%); visibility: hidden; transition: transform .26s cubic-bezier(.3, .8, .3, 1), visibility 0s .26s; }
      .lateral.abierto { transform: none; visibility: visible; transition-delay: 0s; box-shadow: 0 0 48px rgb(0 0 0 / .4); }
      .ph-m { display: flex; justify-content: flex-end; padding: 12px 12px 0; }
      .cerrar { display: inline-grid; }
      .velo { display: block; position: fixed; inset: 0; z-index: 55; background: rgb(13 21 36 / .55); backdrop-filter: blur(2px);
        opacity: 0; pointer-events: none; transition: opacity .2s; }
      .velo.on { opacity: 1; pointer-events: auto; }
    }
    @media (max-width: 600px) {
      .top { padding: 8px 10px 0; }
      .mod { height: 36px; padding: 0 12px; font-size: .86rem; }
      .toasts { left: 16px; }
      .toast { min-width: 0; max-width: none; }
      .logo-img { height: 34px; max-width: 150px; }
    }
    @media (max-width: 380px) {
      .ibtn { width: 38px; height: 38px; }
      .acciones { gap: 6px; }
      .toasts { left: 10px; right: 10px; }
    }
  `],
})
export class ShellComponent implements OnInit {
  readonly auth: AuthService = inject(AuthService);
  readonly rt: TiempoRealService = inject(TiempoRealService);
  private readonly router: Router = inject(Router);
  private readonly doc: Document = inject(DOCUMENT);

  /** Tema visual (claro/oscuro), recordado en el navegador. */
  readonly tema = signal<Tema>('light');
  readonly drawer = signal(false);
  readonly menuUser = signal(false);

  readonly logo: string = LOGO;

  private readonly url = toSignal(
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), map(() => this.router.url)),
    { initialValue: this.router.url },
  );

  private readonly seccion = computed<string>(() => this.url().split('?')[0].split('/')[1] ?? '');
  readonly enAdmin = computed<boolean>(() => this.seccion() === 'admin');
  readonly enPlataforma = computed<boolean>(() => this.seccion() === 'plataforma');
  readonly enCatalogo = computed<boolean>(() => this.seccion() === 'catalogo');
  readonly enPedidos = computed<boolean>(() => this.seccion() === 'pedidos');
  readonly enCursos = computed<boolean>(() => this.seccion() === 'cursos-admin');
  readonly enAnuncios = computed<boolean>(() => this.seccion() === 'anuncios-admin');
  readonly enAgenda = computed<boolean>(() => this.seccion() === 'agenda-admin');
  readonly enMiAgenda = computed<boolean>(() => this.seccion() === 'mi-agenda');
  readonly enLegal = computed<boolean>(() => this.seccion() === 'legal-admin');
  readonly enAvisos = computed<boolean>(() => this.seccion() === 'avisos-admin');
  readonly enVentas = computed<boolean>(() => this.seccion() === 'ventas-admin');
  readonly enCrm = computed<boolean>(() => this.seccion() === 'crm-admin');
  readonly enMiCrm = computed<boolean>(() => this.seccion() === 'mi-crm');
  readonly enSeguridad = computed<boolean>(() => this.seccion() === 'seguridad');
  /** Dentro de un curso el menú lateral se oculta para dar espacio al reproductor. */
  readonly enReproductor = computed<boolean>(() => {
    const p = this.url().split('?')[0].split('/');
    return p.length >= 4 && p[2] === 'capacitacion';
  });
  readonly enCuenta = computed<boolean>(() => this.seccion() === 'cuenta');
  readonly modulo = computed<string>(() => (MODULOS.some((x) => x.id === this.seccion()) ? this.seccion() : ''));
  readonly nombreModulo = computed<string>(() => MODULOS.find((x) => x.id === this.modulo())?.label ?? '');
  readonly modulosVisibles = computed(() => MODULOS.filter((m) => this.auth.puede(`${m.id}:ver`)));
  private readonly menuServ: ServiciosMenuService = inject(ServiciosMenuService);
  readonly crm: CrmFlagService = inject(CrmFlagService);
  /** "Servicios" aparece solo si el superadmin lo habilitó para este módulo y el usuario es titular. */
  readonly verServicios = computed<boolean>(() => !!this.menuServ.habilitados()[this.modulo()]);

  /** Todas las opciones del módulo; las que el plan no incluye salen bloqueadas (con candado). */
  readonly menuModulo = computed(() =>
    MENU.filter((i) => i.ruta !== 'servicios' || this.verServicios())
        .filter((i) => i.ruta !== 'rnp' ||
          (this.modulo() === 'menor' && this.auth.esTitular() && this.auth.puede('menor:cotizar')))
        .map((i) => ({ ...i, bloqueado: i.ruta !== 'servicios' && !this.auth.puede(`${this.modulo()}:${i.permiso}`) })));

  readonly rolNombre = computed<string>(() => ROLES[this.auth.usuario()?.rol ?? ''] ?? '');
  readonly nombreUsuario = computed<string>(() => this.auth.usuario()?.nombre || this.auth.usuario()?.usuario || '');
  readonly inicial = computed<string>(() => (this.nombreUsuario().trim()[0] ?? '?').toUpperCase());

  /** Hay panel lateral solo en Administración y dentro de un módulo (salvo el reproductor de cursos). */
  readonly hayPanel = computed<boolean>(() => this.enAdmin() || (!!this.modulo() && !this.enReproductor()));
  readonly panelTitulo = computed<string>(() => (this.enAdmin() ? 'Administración' : this.nombreModulo()));

  /** Módulos del header: mismas condiciones de visibilidad que antes. */
  readonly modulosNav = computed<ModItem[]>(() => {
    const r: ModItem[] = [];
    if ((this.auth.esEjecutivo() || this.auth.esAsesor()) && this.crm.activo()) {
      r.push({ id: 'mi-crm', label: 'Mi CRM', icon: 'crm', on: this.enMiCrm(), badge: 0, ir: () => this.irMiCrm() });
    }
    if (this.auth.esAsesor()) {
      r.push({ id: 'mi-agenda', label: 'Mi agenda', icon: 'agenda', on: this.enMiAgenda(), badge: 0, ir: () => this.irMiAgenda() });
    }
    for (const m of this.modulosVisibles()) {
      r.push({ id: m.id, label: m.label, icon: m.id, on: this.modulo() === m.id, badge: m.id === 'menor' ? this.rt.sinVer() : 0, ir: () => this.ir(m.id) });
    }
    if (this.auth.esAdmin()) {
      r.push({ id: 'admin', label: 'Administración', icon: 'admin', on: this.enAdmin(), badge: 0, ir: () => this.irAdmin() });
    }
    if (this.auth.esSuperadmin()) {
      r.push(
        { id: 'plataforma', label: 'Plataforma', icon: 'plataforma', on: this.enPlataforma(), badge: 0, ir: () => this.irPlataforma() },
        { id: 'catalogo', label: 'Catálogo', icon: 'catalogo', on: this.enCatalogo(), badge: 0, ir: () => this.irCatalogo() },
        { id: 'pedidos', label: 'Pedidos', icon: 'pedidos', on: this.enPedidos(), badge: 0, ir: () => this.irPedidos() },
        { id: 'cursos', label: 'Cursos', icon: 'cursos', on: this.enCursos(), badge: 0, ir: () => this.irCursos() },
        { id: 'anuncios', label: 'Anuncios', icon: 'anuncios', on: this.enAnuncios(), badge: 0, ir: () => this.irAnuncios() },
        { id: 'agenda', label: 'Agenda', icon: 'agenda', on: this.enAgenda(), badge: 0, ir: () => this.irAgenda() },
        { id: 'legal', label: 'Legal', icon: 'legal', on: this.enLegal(), badge: 0, ir: () => this.irLegal() },
        { id: 'avisos', label: 'Avisos', icon: 'avisos', on: this.enAvisos(), badge: 0, ir: () => this.irAvisos() },
        { id: 'ventas', label: 'Ventas', icon: 'ventas', on: this.enVentas(), badge: 0, ir: () => this.irVentas() },
      );
      if (this.crm.activo()) {
        r.push({ id: 'crm', label: 'CRM', icon: 'crm', on: this.enCrm(), badge: 0, ir: () => this.irCrm() });
      }
    }
    return r;
  });

  constructor() {
    this.tema.set(this.temaInicial());
    this.aplicarTema(this.tema());
    // Al navegar: cierra el cajón y el menú de usuario, y deja visible el módulo activo en el header
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => {
        this.drawer.set(false);
        this.menuUser.set(false);
        setTimeout(() => this.doc.querySelector('.mods .mod.on')
          ?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }), 60);
      });
  }

  ngOnInit(): void {
    // Sincroniza rol y permisos con el servidor y, recién entonces, abre el tiempo real
    this.auth.refrescar().subscribe({
      next: () => { this.rt.iniciar(); this.menuServ.cargar(); this.crm.cargar(); },
      error: () => undefined, // un 401 lo maneja el interceptor
    });
  }

  // ---- Tema claro / oscuro ----
  private temaInicial(): Tema {
    try {
      const g = localStorage.getItem(CLAVE_TEMA);
      if (g === 'dark' || g === 'light') return g;
    } catch { /* almacenamiento no disponible */ }
    return this.doc.defaultView?.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  private aplicarTema(t: Tema): void {
    const raiz = this.doc.documentElement;
    raiz.setAttribute('data-theme', t);
    raiz.style.colorScheme = t;
  }
  alternarTema(): void {
    const t: Tema = this.tema() === 'dark' ? 'light' : 'dark';
    this.tema.set(t);
    this.aplicarTema(t);
    try { localStorage.setItem(CLAVE_TEMA, t); } catch { /* ignorar */ }
  }

  // ---- Interfaz ----
  alternarDrawer(ev: Event): void { ev.stopPropagation(); this.menuUser.set(false); this.drawer.update((v) => !v); }
  alternarMenuUser(ev: Event): void { ev.stopPropagation(); this.menuUser.update((v) => !v); }
  cerrarTodo(): void { this.drawer.set(false); this.menuUser.set(false); }

  // ---- Navegación (sin cambios) ----
  ir(id: string): void { this.router.navigate(['/', id]); }
  irAdmin(): void { this.router.navigate(['/admin', 'usuarios']); }
  irPlataforma(): void { this.router.navigate(['/plataforma']); }
  irCatalogo(): void { this.router.navigate(['/catalogo']); }
  irPedidos(): void { this.router.navigate(['/pedidos']); }
  irCursos(): void { this.router.navigate(['/cursos-admin']); }
  irAnuncios(): void { this.router.navigate(['/anuncios-admin']); }
  irAgenda(): void { this.router.navigate(['/agenda-admin']); }
  irMiAgenda(): void { this.router.navigate(['/mi-agenda']); }
  irLegal(): void { this.router.navigate(['/legal-admin']); }
  irAvisos(): void { this.router.navigate(['/avisos-admin']); }
  irVentas(): void { this.router.navigate(['/ventas-admin']); }
  irCrm(): void { this.router.navigate(['/crm-admin']); }
  irMiCrm(): void { this.router.navigate(['/mi-crm']); }
  irSeguridad(): void { this.router.navigate(['/seguridad']); }
  irCuenta(): void { this.router.navigate(['/cuenta']); }

  abrirAsignaciones(idToast: number): void {
    this.rt.cerrarToast(idToast);
    this.router.navigate(['/menor', 'asignaciones']);
  }

  salir(): void {
    this.rt.detener();
    this.auth.salir();
    this.router.navigate(['/login']);
  }
}