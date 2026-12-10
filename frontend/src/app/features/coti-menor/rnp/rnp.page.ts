import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RnpEstado, RnpService } from './rnp.service';

@Component({
  selector: 'app-rnp',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="wrap">
      <section class="card" [attr.aria-busy]="cargando()">

        <!-- Cabecera -->
        <header class="head">
          <span class="badge-ico">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 4.5-3.2 8.2-8 9-4.8-.8-8-4.5-8-9V6l8-3Z"/><path d="M9 12l2 2 4-4"/></svg>
          </span>
          <div class="h-txt">
            <h2>Integrar RNP</h2>
            <p class="sub">Vincula tu Registro Nacional de Proveedores para cotizar desde la plataforma</p>
          </div>
        </header>

        @if (est(); as e) {

          @if (!e.puede_vincular) {
            <!-- Sin permiso -->
            <div class="note warn">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
              <p>Tu cuenta no puede integrar el RNP. Se requiere una cuenta registrada con RUC y ser titular.</p>
            </div>

          } @else if (e.vinculada) {
            <!-- Vinculado -->
            <div class="status" [class.on]="e.conectada && e.estado !== 'bloqueada'" [class.bad]="e.estado === 'bloqueada'">
              <div class="st-top">
                <span class="st-label">RUC vinculado</span>
                <span class="pill" [class.off]="!e.conectada" [class.bad]="e.estado === 'bloqueada'" role="status">
                  <i class="dot"></i>{{ e.estado === 'bloqueada' ? 'Bloqueado' : e.conectada ? 'Conectado' : 'Desconectado' }}
                </span>
              </div>
              <div class="ruc-box">
                <span class="ruc-ico">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h6M9 11h6M9 15h3"/></svg>
                </span>
                <b>{{ e.ruc_enmascarado }}</b>
              </div>
            </div>

            @if (e.error || (!e.conectada && e.sesion_error)) {
              <div class="note bad">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>
                <p>{{ e.error || e.sesion_error }}</p>
              </div>
            }

            <div class="actions">
              <button type="button" class="btn primary" (click)="probar()" [disabled]="cargando() || e.estado === 'bloqueada'">
                @if (cargando()) {
                  <span class="spin"></span> {{ e.conectada ? 'Verificando…' : 'Conectando…' }}
                } @else {
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></svg>
                  {{ e.conectada ? 'Verificar conexión' : 'Conectar' }}
                }
              </button>
              <button type="button" class="btn danger" (click)="quitar()" [disabled]="cargando()">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/></svg>
                Quitar RNP
              </button>
            </div>

          } @else {
            <!-- Formulario -->
            <p class="hint">Usa el RUC y la clave de tu RNP. El RUC debe ser el de tu cuenta.</p>

            <div class="field">
              <label for="rnp-ruc">RUC</label>
              <div class="inp">
                <svg class="l-ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h6M9 11h6M9 15h3"/></svg>
                <input #ruc id="rnp-ruc" placeholder="RUC (11 dígitos)" maxlength="11" inputmode="numeric" autocomplete="off" [disabled]="cargando()" />
              </div>
            </div>

            <div class="field">
              <label for="rnp-clave">Clave RNP</label>
              <div class="inp">
                <svg class="l-ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
                <input #clave id="rnp-clave" [type]="verClave() ? 'text' : 'password'" placeholder="Ingresa tu clave" autocomplete="off" [disabled]="cargando()" />
                <button type="button" class="eye" (click)="verClave.set(!verClave())" [attr.aria-label]="verClave() ? 'Ocultar clave' : 'Mostrar clave'">
                  @if (verClave()) {
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.9 17.9A10.1 10.1 0 0 1 12 20c-7 0-10-8-10-8a17.7 17.7 0 0 1 4.1-5.9M9.9 4.2A9.7 9.7 0 0 1 12 4c7 0 10 8 10 8a17.8 17.8 0 0 1-2.2 3.2M1 1l22 22"/></svg>
                  } @else {
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/></svg>
                  }
                </button>
              </div>
            </div>

            <button type="button" class="btn primary block" (click)="vincular(ruc.value, clave.value)" [disabled]="cargando()">
              @if (cargando()) {
                <span class="spin"></span> Guardando…
              } @else {
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>
                Vincular
              }
            </button>
          }

        } @else {
          <!-- Cargando estado inicial -->
          <div class="skel" role="status" aria-live="polite">
            <i class="sk w40"></i><i class="sk h44"></i><i class="sk h44"></i><i class="sk h44"></i>
          </div>
        }

        @if (error()) {
          <div class="note bad" role="alert">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>
            <p>{{ error() }}</p>
          </div>
        }
      </section>
    </main>`,
  styles: [`
    /* =====================================================
       Integrar RNP — misma paleta que Contrataciones (verde de marca)
       Tema claro / oscuro: lee data-theme del <html> que pone el shell
       ===================================================== */
    :host {
      --ink: #1b2438; --muted: #6b7589; --line: #e1e7ee; --line-2: #cdd5df;
      --bg: #f3f6f9; --surface: #ffffff; --soft: #f5f7fa; --field: #ffffff;
      --pri: #079a5b; --pri-h: #068650; --on-pri: #ffffff;
      --acc: #06b86a; --acc-ink: #04804a; --acc-soft: #e4f7ee;
      --ok: #0a9a5a; --ok-bg: #e3f6ec;
      --warn: #b45f06; --warn-bg: #fff1d6;
      --danger: #d1383a; --danger-bg: #fde8e7;
      --ring: rgb(6 184 106 / .22);
      --sk-a: #e8edf2; --sk-b: #f6f8fa;
      --radius: 22px;
      --shadow: 0 1px 2px rgb(27 36 56 / .05);
      --shadow-h: 0 16px 32px -18px rgb(27 36 56 / .3);

      display: block; min-height: 100%; color: var(--ink); background: var(--bg);
      font-family: 'DM Sans', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 14px;
      -webkit-font-smoothing: antialiased; transition: background-color .2s, color .2s;
    }
    :host-context([data-theme='dark']) {
      --ink: #e8edf5; --muted: #95a2ba; --line: #2a3550; --line-2: #3a4870;
      --bg: #0d1524; --surface: #1b2438; --soft: #151e32; --field: #131b2e;
      --pri: #06b86a; --pri-h: #05a35d; --on-pri: #ffffff;
      --acc: #06b86a; --acc-ink: #5fe3a8; --acc-soft: rgb(6 184 106 / .16);
      --ok: #4ade9a; --ok-bg: rgb(6 184 106 / .16);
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

    .wrap { display: flex; justify-content: center; padding: clamp(16px, 4vw, 44px) clamp(12px, 2vw, 24px); }
    .card {
      position: relative; overflow: hidden; width: 100%; max-width: 520px; display: flex; flex-direction: column; gap: 18px;
      padding: 28px 28px 26px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow-h);
    }
    .card::before { content: ''; position: absolute; inset: 0 0 auto 0; height: 4px; background: linear-gradient(90deg, var(--acc), var(--pri)); }

    /* ---------- Cabecera ---------- */
    .head { display: flex; align-items: center; gap: 14px; padding-top: 4px; }
    .badge-ico { display: grid; place-items: center; width: 50px; height: 50px; border-radius: 16px; background: var(--acc-soft); color: var(--acc); flex: none; }
    .h-txt { min-width: 0; }
    h2 { margin: 0; font-size: 1.3rem; font-weight: 700; letter-spacing: -.02em; line-height: 1.2; }
    .sub { margin: 3px 0 0; font-size: .82rem; color: var(--muted); line-height: 1.45; }
    .hint { margin: 0; font-size: .86rem; color: var(--muted); line-height: 1.55; }

    /* ---------- Formulario ---------- */
    .field { display: flex; flex-direction: column; gap: 7px; }
    label { font-size: .8rem; font-weight: 600; color: var(--ink); }
    .inp { position: relative; display: flex; align-items: center; }
    .l-ico { position: absolute; left: 14px; color: var(--muted); pointer-events: none; transition: color .15s; }
    .inp:focus-within .l-ico { color: var(--acc); }
    .inp input {
      width: 100%; height: 46px; padding: 0 44px 0 42px; font: inherit; font-size: .92rem; color: var(--ink);
      background: var(--field); border: 1px solid var(--line-2); border-radius: 14px; outline: none; transition: border-color .15s, box-shadow .15s, background .15s;
    }
    .inp input::placeholder { color: var(--muted); opacity: .75; }
    .inp input:hover:not(:disabled) { border-color: var(--muted); }
    .inp input:focus { border-color: var(--acc); box-shadow: 0 0 0 3px var(--ring); }
    .inp input:disabled { background: var(--soft); cursor: not-allowed; opacity: .75; }
    .eye { position: absolute; right: 6px; display: grid; place-items: center; width: 34px; height: 34px; border: 0; border-radius: 50%; background: transparent; color: var(--muted); cursor: pointer; transition: color .15s, background .15s; }
    .eye:hover { color: var(--acc-ink); background: var(--acc-soft); }

    /* ---------- Botones ---------- */
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 44px; padding: 0 22px;
      font: inherit; font-size: .88rem; font-weight: 600; border-radius: 999px; border: 1px solid transparent; cursor: pointer;
      transition: background .15s, border-color .15s, transform .05s, opacity .15s;
    }
    .btn:active:not(:disabled) { transform: translateY(1px); }
    .btn:disabled { opacity: .5; cursor: not-allowed; }
    .btn.block { width: 100%; }
    .btn.primary { background: var(--pri); border-color: var(--pri); color: var(--on-pri); }
    .btn.primary:hover:not(:disabled) { background: var(--pri-h); border-color: var(--pri-h); }
    .btn.danger { background: var(--surface); color: var(--danger); border-color: color-mix(in srgb, var(--danger) 35%, var(--line)); }
    .btn.danger:hover:not(:disabled) { background: var(--danger-bg); border-color: var(--danger); }
    .actions { display: flex; gap: 10px; flex-wrap: wrap; }
    .actions .btn { flex: 1 1 160px; }

    /* ---------- Estado del RUC vinculado ---------- */
    .status {
      display: flex; flex-direction: column; gap: 12px; padding: 16px 18px; background: var(--soft);
      border: 1px solid var(--line); border-radius: 20px; transition: border-color .2s, background .2s;
    }
    .status.on { background: var(--acc-soft); border-color: color-mix(in srgb, var(--acc) 40%, var(--line)); }
    .status.bad { background: var(--danger-bg); border-color: color-mix(in srgb, var(--danger) 35%, var(--line)); }
    .st-top { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .st-label { font-size: .7rem; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
    .ruc-box { display: flex; align-items: center; gap: 12px; }
    .ruc-ico { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 12px; background: var(--surface); color: var(--acc); flex: none; box-shadow: 0 1px 3px rgb(0 0 0 / .08); }
    .ruc-box b { font-size: 1.2rem; letter-spacing: .06em; font-variant-numeric: tabular-nums; }

    .pill { display: inline-flex; align-items: center; gap: 7px; padding: 5px 13px; border-radius: 999px; font-size: .76rem; font-weight: 700; background: var(--surface); color: var(--ok); }
    .pill .dot { position: relative; width: 8px; height: 8px; border-radius: 50%; background: currentColor; flex: none; }
    .status.on .pill .dot::after { content: ''; position: absolute; inset: -4px; border-radius: 50%; border: 2px solid currentColor; opacity: 0; animation: latido 2s ease-out infinite; }
    .pill.off { color: var(--muted); }
    .pill.bad { color: var(--danger); }
    @keyframes latido { 0% { transform: scale(.6); opacity: .7; } 100% { transform: scale(1.5); opacity: 0; } }

    /* ---------- Avisos ---------- */
    .note { display: flex; gap: 10px; align-items: flex-start; padding: 12px 16px; border-radius: 16px; font-size: .84rem; line-height: 1.5; border: 1px solid; }
    .note p { margin: 0; }
    .note svg { flex: none; margin-top: 1px; }
    .note.warn { background: var(--warn-bg); color: var(--warn); border-color: color-mix(in srgb, var(--warn) 30%, var(--line)); }
    .note.bad { background: var(--danger-bg); color: var(--danger); border-color: color-mix(in srgb, var(--danger) 30%, var(--line)); }

    /* ---------- Loaders ---------- */
    .spin { width: 16px; height: 16px; border-radius: 50%; border: 2px solid rgb(255 255 255 / .4); border-top-color: #fff; animation: giro .7s linear infinite; }
    @keyframes giro { to { transform: rotate(360deg); } }
    .skel { display: flex; flex-direction: column; gap: 12px; }
    .sk { display: block; height: 14px; border-radius: 8px; background: linear-gradient(100deg, var(--sk-a) 30%, var(--sk-b) 50%, var(--sk-a) 70%) 0 0 / 200% 100%; animation: brillo 1.3s ease-in-out infinite; }
    .sk.w40 { width: 40%; }
    .sk.h44 { height: 46px; border-radius: 14px; }
    @keyframes brillo { to { background-position: -200% 0; } }

    @media (max-width: 480px) {
      .card { padding: 22px 18px 20px; gap: 16px; }
      .badge-ico { width: 44px; height: 44px; border-radius: 14px; }
      h2 { font-size: 1.15rem; }
      .actions .btn { flex: 1 1 100%; }
    }
    @media (prefers-reduced-motion: reduce) { * { animation-duration: 2.4s !important; transition: none !important; } }
  `],
})
export class RnpPage implements OnInit {
  private readonly api = inject(RnpService);
  readonly est = this.api.actual;
  readonly cargando = signal(false);
  readonly error = signal('');
  readonly verClave = signal(false);

  ngOnInit(): void { this.cargar(); }
  private cargar(): void { this.api.estado().subscribe({ error: () => undefined }); }

  vincular(ruc: string, clave: string): void {
    if (!/^\d{11}$/.test(ruc) || !clave) { this.error.set('Revisa el RUC y la clave'); return; }
    this.cargando.set(true); this.error.set('');
    this.api.vincular(ruc, clave).subscribe({
      next: () => { this.cargando.set(false); this.cargar(); },
      error: (e) => { this.cargando.set(false); this.error.set(e?.error?.detail ?? 'No se pudo vincular'); },
    });
  }

  probar(): void {
    this.cargando.set(true); this.error.set('');
    this.api.probar().subscribe({
      next: () => { this.cargando.set(false); this.cargar(); },
      error: (e) => {
        this.cargando.set(false);
        this.error.set(e?.error?.detail ?? 'No se pudo conectar');
        this.cargar();
      },
    });
  }

  quitar(): void {
    this.cargando.set(true);
    this.api.quitar().subscribe({
      next: () => { this.cargando.set(false); this.cargar(); },
      error: () => this.cargando.set(false),
    });
  }
}