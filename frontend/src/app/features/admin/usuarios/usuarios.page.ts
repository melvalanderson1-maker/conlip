import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../../../core/auth.service';
import { Catalogo, UsuarioAdmin, UsuarioCambios, UsuariosService } from './usuarios.service';

const ROLES = [
  { id: 'admin', nombre: 'Administrador' },
  { id: 'cotizador', nombre: 'Cotizador' },
  { id: 'visualizador', nombre: 'Visualizador' },
];

@Component({
  selector: 'app-usuarios',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <div class="cab">
        <div class="cab-txt">
          <span class="eyebrow">Mi empresa</span>
          <h2>Usuarios</h2>
          <p class="sub">Crea usuarios, asigna su rol y marca a qué módulos y acciones tienen acceso.</p>
        </div>
        <div class="cupo">
          @if (catalogo(); as c) { <span class="sub">Usuarios: {{ c.usados }} / {{ c.cupo }}</span> }
          <button class="btn primary" [disabled]="sinCupo()" (click)="nuevo()">+ Nuevo usuario</button>
        </div>
      </div>

      @if (error()) { <p class="error">{{ error() }}</p> }

      <div class="tabla-wrap">
        <table class="tabla">
          <thead>
            <tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Accesos</th><th>Estado</th><th></th></tr>
          </thead>
          <tbody>
            @for (u of usuarios(); track u.id) {
              <tr [class.off]="!u.activo">
                <td data-label="Usuario"><b>{{ u.usuario }}</b></td>
                <td data-label="Nombre">{{ u.nombre }}</td>
                <td data-label="Rol"><span class="rol r-{{ u.rol }}">{{ rolNombre(u.rol) }}</span></td>
                <td class="acc" data-label="Accesos">{{ u.rol === 'admin' ? 'Acceso total' : resumen(u) }}</td>
                <td data-label="Estado"><span class="est" [class.est-off]="!u.activo">{{ u.activo ? 'Activo' : 'Desactivado' }}</span></td>
                <td class="btns">
                  <button class="btn" (click)="editar(u)">Editar</button>
                  @if (u.id !== auth.usuario()?.id) {
                    <button class="btn" (click)="alternarActivo(u)">{{ u.activo ? 'Desactivar' : 'Activar' }}</button>
                  }
                </td>
              </tr>
            } @empty {
              <tr><td colspan="6" class="vacio">{{ cargando() ? 'Cargando…' : 'Sin usuarios' }}</td></tr>
            }
          </tbody>
        </table>
      </div>
    </div>

    @if (abierto()) {
      <div class="overlay" (click)="cerrar()">
        <form class="modal" (click)="$event.stopPropagation()" (submit)="$event.preventDefault(); guardar()">
          <h3>{{ editId() === null ? 'Nuevo usuario' : 'Editar usuario' }}</h3>

          <div class="grid2">
            <label>Usuario
              <input type="text" autocomplete="off" [value]="fUsuario()" [disabled]="editId() !== null"
                     (input)="fUsuario.set($any($event.target).value)" />
            </label>
            <label>Nombre
              <input type="text" autocomplete="off" [value]="fNombre()" (input)="fNombre.set($any($event.target).value)" />
            </label>
            <label>{{ editId() === null ? 'Clave' : 'Nueva clave (opcional)' }}
              <input type="password" autocomplete="new-password" [value]="fClave()"
                     (input)="fClave.set($any($event.target).value)" />
              <small>Mínimo 10 caracteres, con letras y números.</small>
            </label>
            <label>Rol
              <select [disabled]="fRol() === 'admin'" (change)="cambiarRol($any($event.target).value)">
                @for (r of roles; track r.id) {
                  @if (r.id !== 'admin' || fRol() === 'admin') {
                    <option [value]="r.id" [selected]="fRol() === r.id">{{ r.nombre }}</option>
                  }
                }
              </select>
            </label>
          </div>

          @if (catalogo(); as cat) {
            <h4>Permisos</h4>
            @if (esAdminRol()) {
              <p class="nota">El administrador tiene acceso total a todos los módulos y a la gestión de usuarios.</p>
            } @else {
              <p class="nota">Al elegir un rol se marcan sus permisos habituales; puedes ajustarlos.</p>
            }
            <div class="matriz-wrap">
              <table class="matriz">
                <thead>
                  <tr>
                    <th>Módulo</th>
                    @for (a of cat.acciones; track a.id) { <th>{{ a.nombre }}</th> }
                  </tr>
                </thead>
                <tbody>
                  @for (m of cat.modulos; track m.id) {
                    <tr>
                      <td>{{ m.nombre }}</td>
                      @for (a of cat.acciones; track a.id) {
                        <td>
                          <input type="checkbox" [disabled]="esAdminRol()"
                                 [checked]="esAdminRol() || tiene(m.id + ':' + a.id)"
                                 (change)="toggle(m.id + ':' + a.id, $any($event.target).checked)" />
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          @if (errorForm()) { <p class="error">{{ errorForm() }}</p> }

          <div class="pie">
            <button type="button" class="btn" (click)="cerrar()">Cancelar</button>
            <button type="submit" class="btn primary" [disabled]="guardando()">
              {{ guardando() ? 'Guardando…' : 'Guardar' }}
            </button>
          </div>
        </form>
      </div>
    }
  `,
  styles: [`
    /* ========== Paleta (azul marino + verde) — modo claro por defecto ========== */
    :host {
      --s-surface: #ffffff;
      --s-surface-2: #f3f6fb;
      --s-line: #dbe1ee;
      --s-line-2: #c3cce2;
      --s-ink: #0f1629;
      --s-muted: #5d6a91;
      --s-accent: #10b981;
      --s-accent-d: #0d9668;
      --s-accent-l: #34d399;
      --s-accent-txt: #047857;
      --s-on-accent: #04201a;
      --s-ok-bg: rgba(16, 185, 129, .1);
      --s-ok-line: rgba(16, 185, 129, .4);
      --s-ok-txt: #047857;
      --s-slate-bg: rgba(71, 85, 140, .12);
      --s-slate-txt: #3b4a82;
      --s-err-bg: rgba(225, 29, 72, .07);
      --s-err-line: rgba(225, 29, 72, .35);
      --s-err-txt: #be123c;
      --s-hover: rgba(16, 185, 129, .06);
      --s-shadow: 0 18px 40px -28px rgba(15, 22, 41, .35);
      --s-overlay: rgba(11, 16, 32, .6);
      display: block;
      color: var(--s-ink);
      font-family: 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    }

    /* ========== Modo oscuro: según el sistema ========== */
    @media (prefers-color-scheme: dark) {
      :host {
        --s-surface: #1a2340;
        --s-surface-2: #131a30;
        --s-line: #28324f;
        --s-line-2: #36426a;
        --s-ink: #e8ecf6;
        --s-muted: #8c97b8;
        --s-accent-txt: #34d399;
        --s-ok-bg: rgba(16, 185, 129, .12);
        --s-ok-line: rgba(52, 211, 153, .4);
        --s-ok-txt: #6ee7b7;
        --s-slate-bg: rgba(140, 151, 184, .16);
        --s-slate-txt: #b4c0e4;
        --s-err-bg: rgba(248, 113, 113, .1);
        --s-err-line: rgba(248, 113, 113, .35);
        --s-err-txt: #fca5a5;
        --s-hover: rgba(52, 211, 153, .06);
        --s-shadow: 0 24px 50px -30px rgba(0, 0, 0, .7);
        --s-overlay: rgba(2, 4, 12, .72);
      }
    }
    /* Si la app marca el tema en <html>, manda ese */
    :host-context([data-theme='dark']), :host-context(.dark), :host-context(.dark-theme) {
      --s-surface: #1a2340;
      --s-surface-2: #131a30;
      --s-line: #28324f;
      --s-line-2: #36426a;
      --s-ink: #e8ecf6;
      --s-muted: #8c97b8;
      --s-accent-txt: #34d399;
      --s-ok-bg: rgba(16, 185, 129, .12);
      --s-ok-line: rgba(52, 211, 153, .4);
      --s-ok-txt: #6ee7b7;
      --s-slate-bg: rgba(140, 151, 184, .16);
      --s-slate-txt: #b4c0e4;
      --s-err-bg: rgba(248, 113, 113, .1);
      --s-err-line: rgba(248, 113, 113, .35);
      --s-err-txt: #fca5a5;
      --s-hover: rgba(52, 211, 153, .06);
      --s-shadow: 0 24px 50px -30px rgba(0, 0, 0, .7);
      --s-overlay: rgba(2, 4, 12, .72);
    }
    :host-context([data-theme='light']), :host-context(.light), :host-context(.light-theme) {
      --s-surface: #ffffff;
      --s-surface-2: #f3f6fb;
      --s-line: #dbe1ee;
      --s-line-2: #c3cce2;
      --s-ink: #0f1629;
      --s-muted: #5d6a91;
      --s-accent-txt: #047857;
      --s-ok-bg: rgba(16, 185, 129, .1);
      --s-ok-line: rgba(16, 185, 129, .4);
      --s-ok-txt: #047857;
      --s-slate-bg: rgba(71, 85, 140, .12);
      --s-slate-txt: #3b4a82;
      --s-err-bg: rgba(225, 29, 72, .07);
      --s-err-line: rgba(225, 29, 72, .35);
      --s-err-txt: #be123c;
      --s-hover: rgba(16, 185, 129, .06);
      --s-shadow: 0 18px 40px -28px rgba(15, 22, 41, .35);
      --s-overlay: rgba(11, 16, 32, .6);
    }

    * { box-sizing: border-box; }

    /* ========== Estructura ========== */
    .wrap { width: 100%; max-width: 1180px; margin-inline: auto; padding: clamp(12px, 3vw, 28px); display: flex; flex-direction: column; gap: 14px; }

    .cab {
      position: relative; overflow: hidden;
      display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
      padding: clamp(18px, 4vw, 30px);
      border-radius: 18px;
      border: 1px solid #28324f;
      background: linear-gradient(135deg, #0b1020 0%, #141c33 55%, #0f2a2a 100%);
      box-shadow: var(--s-shadow);
    }
    .cab::after {
      content: ''; position: absolute; right: -60px; top: -80px; width: 240px; height: 240px; border-radius: 50%;
      background: radial-gradient(circle, rgba(16, 185, 129, .35), transparent 70%);
      pointer-events: none;
    }
    .cab > * { position: relative; z-index: 1; }
    .cab-txt { flex: 1 1 280px; min-width: 0; }
    .eyebrow { display: inline-block; margin-bottom: 6px; font-size: .72rem; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: #34d399; }
    h2 { margin: 0 0 6px; font-size: clamp(1.35rem, 4.5vw, 1.8rem); letter-spacing: -.015em; color: #ffffff; }
    .sub { margin: 0; color: #b4c0e4; font-size: clamp(.88rem, 2.6vw, .98rem); line-height: 1.5; max-width: 60ch; }
    .cupo { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
    .cupo .sub { white-space: nowrap; font-weight: 600; }

    p.error {
      margin: 0; padding: 11px 14px; border-radius: 12px; font-size: .9rem; font-weight: 600; line-height: 1.45;
      background: var(--s-err-bg); border: 1px solid var(--s-err-line); color: var(--s-err-txt);
    }

    /* ========== Botones ========== */
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      min-height: 40px; padding: 8px 16px;
      font: inherit; font-size: .88rem; font-weight: 700; line-height: 1.2; text-align: center; white-space: nowrap;
      color: var(--s-ink); background: var(--s-surface-2);
      border: 1.5px solid var(--s-line-2); border-radius: 11px; cursor: pointer;
      transition: transform .15s, background .2s, border-color .2s, box-shadow .2s;
    }
    .btn:hover:not(:disabled) { border-color: var(--s-accent); background: var(--s-surface); transform: translateY(-1px); }
    .btn:active:not(:disabled) { transform: scale(.98); }
    .btn:disabled { opacity: .5; cursor: not-allowed; }
    .btn.primary {
      color: var(--s-on-accent); border-color: transparent;
      background: linear-gradient(100deg, var(--s-accent-d) 0%, var(--s-accent) 50%, var(--s-accent-l) 100%);
      box-shadow: 0 10px 22px -8px rgba(16, 185, 129, .55);
    }
    .btn.primary:hover:not(:disabled) { border-color: transparent; box-shadow: 0 14px 28px -8px rgba(16, 185, 129, .65); }
    .btn.primary:disabled { box-shadow: none; }
    .btn:focus-visible, input:focus-visible, select:focus-visible { outline: 3px solid rgba(52, 211, 153, .6); outline-offset: 2px; }

    /* ========== Tabla de usuarios ========== */
    .tabla-wrap {
      overflow-x: auto; -webkit-overflow-scrolling: touch;
      background: var(--s-surface); border: 1px solid var(--s-line); border-radius: 18px; box-shadow: var(--s-shadow);
    }
    .tabla { width: 100%; border-collapse: collapse; font-size: .92rem; }
    .tabla th {
      padding: 13px 16px; text-align: left; white-space: nowrap;
      font-size: .74rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase;
      color: var(--s-muted); background: var(--s-surface-2); border-bottom: 1px solid var(--s-line);
    }
    .tabla td { padding: 13px 16px; vertical-align: middle; border-bottom: 1px solid var(--s-line); color: var(--s-ink); }
    .tabla tbody tr:last-child td { border-bottom: 0; }
    .tabla tbody tr:hover { background: var(--s-hover); }
    .tabla tr.off td { opacity: .55; }
    .tabla tr.off td.btns { opacity: 1; }
    .acc { max-width: 340px; color: var(--s-muted); font-size: .86rem; line-height: 1.45; }
    .btns { white-space: nowrap; text-align: right; }
    .btns .btn + .btn { margin-left: 8px; }
    .vacio { padding: 36px 16px !important; text-align: center; color: var(--s-muted); }

    .rol { display: inline-block; padding: 4px 11px; border-radius: 999px; font-size: .78rem; font-weight: 700; white-space: nowrap; }
    .r-admin { background: var(--s-ok-bg); color: var(--s-ok-txt); border: 1px solid var(--s-ok-line); }
    .r-cotizador { background: var(--s-slate-bg); color: var(--s-slate-txt); border: 1px solid var(--s-line-2); }
    .r-visualizador { background: var(--s-surface-2); color: var(--s-muted); border: 1px solid var(--s-line-2); }
    .est { font-size: .86rem; font-weight: 600; color: var(--s-ok-txt); }
    .est-off { color: var(--s-muted); }

    /* ========== Modal ========== */
    .overlay {
      position: fixed; inset: 0; z-index: 1000;
      display: grid; place-items: center;
      padding: clamp(10px, 3vw, 24px);
      background: var(--s-overlay);
      -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px);
      overflow-y: auto;
    }
    .modal {
      width: min(760px, 100%); max-height: calc(100dvh - 24px); overflow-y: auto;
      display: flex; flex-direction: column; gap: 14px;
      padding: clamp(16px, 4vw, 28px);
      background: var(--s-surface); color: var(--s-ink);
      border: 1px solid var(--s-line); border-radius: 18px;
      box-shadow: 0 40px 80px -30px rgba(0, 0, 0, .7);
      animation: entrar .25s ease both;
    }
    @keyframes entrar { from { opacity: 0; transform: translateY(14px) scale(.98); } to { opacity: 1; transform: none; } }
    h3 { margin: 0; font-size: clamp(1.05rem, 3.6vw, 1.25rem); color: var(--s-ink); }
    h4 { margin: 8px 0 0; font-size: clamp(.95rem, 3vw, 1.02rem); color: var(--s-ink); }
    .nota { margin: 0; color: var(--s-muted); font-size: .88rem; line-height: 1.55; }

    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    label { display: flex; flex-direction: column; gap: 7px; min-width: 0; font-size: .86rem; font-weight: 700; color: var(--s-ink); }
    label small { font-size: .76rem; font-weight: 500; color: var(--s-muted); }
    input:not([type='checkbox']), select {
      width: 100%; min-width: 0; min-height: 44px; padding: 10px 14px;
      font: inherit; font-size: 16px; font-weight: 500; color: var(--s-ink);
      background: var(--s-surface-2); border: 1.5px solid var(--s-line-2); border-radius: 12px;
      transition: border-color .2s, box-shadow .2s, background .2s;
    }
    select { appearance: none; -webkit-appearance: none; padding-right: 38px; cursor: pointer;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238c97b8' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");
      background-repeat: no-repeat; background-position: right 12px center; background-size: 18px;
    }
    select option { background: var(--s-surface); color: var(--s-ink); }
    input:not([type='checkbox']):focus, select:focus {
      outline: none; border-color: var(--s-accent); background-color: var(--s-surface);
      box-shadow: 0 0 0 4px rgba(16, 185, 129, .18);
    }
    input:disabled, select:disabled { opacity: .6; cursor: not-allowed; }

    /* Matriz de permisos */
    .matriz-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; border: 1px solid var(--s-line); border-radius: 14px; }
    .matriz { width: 100%; border-collapse: collapse; font-size: .88rem; }
    .matriz th {
      padding: 10px 12px; text-align: center; white-space: nowrap;
      font-size: .74rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase;
      color: var(--s-muted); background: var(--s-surface-2); border-bottom: 1px solid var(--s-line);
    }
    .matriz th:first-child, .matriz td:first-child { text-align: left; position: sticky; left: 0; background: var(--s-surface); z-index: 1; }
    .matriz th:first-child { background: var(--s-surface-2); }
    .matriz td { padding: 10px 12px; text-align: center; border-bottom: 1px solid var(--s-line); }
    .matriz tbody tr:last-child td { border-bottom: 0; }
    .matriz td:first-child { font-weight: 600; white-space: nowrap; }
    .matriz input[type='checkbox'] { width: 20px; height: 20px; accent-color: var(--s-accent); cursor: pointer; }
    .matriz input[type='checkbox']:disabled { cursor: not-allowed; opacity: .7; }

    .pie { display: flex; justify-content: flex-end; gap: 10px; margin-top: 4px; }
    .pie .btn { min-height: 44px; padding-inline: 22px; }

    /* ========== Responsive ========== */
    @media (max-width: 860px) {
      .acc { max-width: 240px; }
    }
    @media (max-width: 720px) {
      .cupo { width: 100%; justify-content: space-between; }
      /* Tabla → tarjetas */
      .tabla-wrap { background: transparent; border: 0; box-shadow: none; overflow: visible; }
      .tabla, .tabla tbody, .tabla tr, .tabla td { display: block; width: 100%; }
      .tabla thead { display: none; }
      .tabla tbody { display: flex; flex-direction: column; gap: 12px; }
      .tabla tr {
        padding: 6px 14px 14px; background: var(--s-surface);
        border: 1px solid var(--s-line); border-radius: 16px; box-shadow: var(--s-shadow);
      }
      .tabla tbody tr:hover { background: var(--s-surface); }
      .tabla td {
        display: flex; align-items: center; justify-content: space-between; gap: 14px;
        padding: 10px 0; text-align: right; border-bottom: 1px solid var(--s-line);
      }
      .tabla td::before {
        content: attr(data-label); flex: none;
        font-size: .72rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--s-muted);
      }
      .tabla td.acc { max-width: none; }
      .tabla td.btns { display: flex; gap: 8px; padding: 12px 0 0; border-bottom: 0; }
      .tabla td.btns::before { display: none; }
      .tabla td.btns .btn { flex: 1; margin: 0; }
      .tabla td.vacio { display: block; text-align: center; }
      .tabla td.vacio::before { display: none; }
      .tabla tr:has(.vacio) { padding: 0; }
    }
    @media (max-width: 600px) {
      .grid2 { grid-template-columns: 1fr; }
      .overlay { align-items: end; padding: 0; }
      .modal { width: 100%; max-height: 94dvh; border-radius: 20px 20px 0 0; border-bottom: 0; padding-bottom: max(18px, env(safe-area-inset-bottom)); animation-name: subir; }
      .pie { position: sticky; bottom: -1px; padding-top: 12px; background: linear-gradient(to top, var(--s-surface) 70%, transparent); flex-direction: column-reverse; }
      .pie .btn { width: 100%; }
    }
    @keyframes subir { from { opacity: 0; transform: translateY(40px); } to { opacity: 1; transform: none; } }
    @media (max-width: 400px) {
      .cab { border-radius: 14px; }
      .cupo { flex-direction: column; align-items: stretch; }
      .cupo .btn { width: 100%; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: .001ms !important; transition-duration: .001ms !important; }
    }
  `],
})
export class UsuariosPage implements OnInit {
  private readonly api: UsuariosService = inject(UsuariosService);
  readonly auth: AuthService = inject(AuthService);
  readonly roles = ROLES;

  readonly usuarios = signal<UsuarioAdmin[]>([]);
  readonly catalogo = signal<Catalogo | null>(null);
  readonly cargando = signal<boolean>(false);
  readonly error = signal<string>('');

  readonly abierto = signal<boolean>(false);
  readonly guardando = signal<boolean>(false);
  readonly errorForm = signal<string>('');
  readonly editId = signal<number | null>(null);
  readonly fUsuario = signal<string>('');
  readonly fNombre = signal<string>('');
  readonly fClave = signal<string>('');
  readonly fRol = signal<string>('visualizador');
  readonly fPermisos = signal<Set<string>>(new Set<string>());
  readonly esAdminRol = computed<boolean>(() => this.fRol() === 'admin');
  readonly sinCupo = computed<boolean>(() => {
    const c = this.catalogo();
    return !!c && c.usados >= c.cupo;
  });

  ngOnInit(): void {
    this.api.catalogo().subscribe({
      next: (c) => this.catalogo.set(c),
      error: (e: HttpErrorResponse) => this.error.set(this.msg(e)),
    });
    this.cargar();
  }

  cargar(): void {
    this.api.catalogo().subscribe({ next: (c) => this.catalogo.set(c), error: () => undefined });
    this.cargando.set(true);
    this.api.listar().subscribe({
      next: (l) => { this.usuarios.set(l); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => { this.error.set(this.msg(e)); this.cargando.set(false); },
    });
  }

  rolNombre(id: string): string { return ROLES.find((r) => r.id === id)?.nombre ?? id; }

  resumen(u: UsuarioAdmin): string {
    const cat = this.catalogo();
    if (!cat) return '';
    const partes = cat.modulos
      .map((m) => {
        const acc = cat.acciones.filter((a) => u.permisos.includes(`${m.id}:${a.id}`)).map((a) => a.id);
        return acc.length ? `${m.nombre} (${acc.join(', ')})` : '';
      })
      .filter(Boolean);
    return partes.length ? partes.join(' · ') : 'Sin accesos';
  }

  nuevo(): void {
    this.editId.set(null);
    this.fUsuario.set(''); this.fNombre.set(''); this.fClave.set('');
    this.cambiarRol('visualizador');
    this.errorForm.set('');
    this.abierto.set(true);
  }

  editar(u: UsuarioAdmin): void {
    this.editId.set(u.id);
    this.fUsuario.set(u.usuario); this.fNombre.set(u.nombre ?? ''); this.fClave.set('');
    this.fRol.set(u.rol);
    this.fPermisos.set(new Set(u.permisos));
    this.errorForm.set('');
    this.abierto.set(true);
  }

  cerrar(): void { this.abierto.set(false); }

  cambiarRol(rol: string): void {
    this.fRol.set(rol);
    this.fPermisos.set(new Set(this.catalogo()?.roles[rol] ?? []));
  }

  tiene(p: string): boolean { return this.fPermisos().has(p); }

  toggle(p: string, marcado: boolean): void {
    const s = new Set(this.fPermisos());
    const [mod, acc] = p.split(':');
    if (marcado) {
      s.add(p); s.add(`${mod}:ver`);
    } else {
      s.delete(p);
      if (acc === 'ver') { s.delete(`${mod}:archivos`); s.delete(`${mod}:cotizar`); }
    }
    this.fPermisos.set(s);
  }

  guardar(): void {
    if (this.guardando()) return;
    this.errorForm.set('');
    const permisos = this.esAdminRol() ? [] : [...this.fPermisos()];
    this.guardando.set(true);

    const ok = () => { this.guardando.set(false); this.cerrar(); this.cargar(); };
    const fallo = (e: HttpErrorResponse) => { this.guardando.set(false); this.errorForm.set(this.msg(e)); };

    const id = this.editId();
    if (id === null) {
      this.api.crear({
        usuario: this.fUsuario().trim(), nombre: this.fNombre().trim(),
        clave: this.fClave(), rol: this.fRol(), permisos,
      }).subscribe({ next: ok, error: fallo });
    } else {
      const cambios: UsuarioCambios = { nombre: this.fNombre().trim(), rol: this.fRol(), permisos };
      if (this.fClave()) cambios.clave = this.fClave();
      this.api.editar(id, cambios).subscribe({ next: ok, error: fallo });
    }
  }

  alternarActivo(u: UsuarioAdmin): void {
    const accion = u.activo ? 'desactivar' : 'activar';
    if (!confirm(`¿Seguro que quieres ${accion} a ${u.usuario}?`)) return;
    this.api.editar(u.id, { activo: !u.activo }).subscribe({
      next: () => this.cargar(),
      error: (e: HttpErrorResponse) => this.error.set(this.msg(e)),
    });
  }

  private msg(e: HttpErrorResponse): string {
    const d = e.error?.detail;
    if (typeof d === 'string') return d;
    if (Array.isArray(d)) return 'Revisa los datos: usuario (3+ caracteres, sin espacios) y clave (10+ caracteres).';
    return 'No se pudo conectar con el servidor';
  }
}