import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-verificar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="caja">
      <form class="card" (submit)="enviar($event)">
        <span class="logo">C</span>
        <h1>Verificación en dos pasos</h1>
        <p class="sub">
          {{ respaldo() ? 'Escribe uno de tus códigos de respaldo (cada uno sirve una sola vez).' : 'Abre tu app de autenticación y escribe el código de 6 dígitos.' }}
        </p>
        <input class="codigo" [value]="codigo()" (input)="codigo.set($any($event.target).value)"
               [attr.inputmode]="respaldo() ? 'text' : 'numeric'" autocomplete="one-time-code" autofocus
               [maxLength]="respaldo() ? 12 : 7" [placeholder]="respaldo() ? 'XXXXX-XXXXX' : '000000'" aria-label="Código de verificación" />
        @if (error()) { <p class="error">{{ error() }}</p> }
        <button type="submit" class="btn" [disabled]="ocupado() || codigo().trim().length < 6">
          {{ ocupado() ? 'Verificando…' : 'Verificar' }}
        </button>
        <button type="button" class="enlace" (click)="alternar()">
          {{ respaldo() ? 'Usar el código de mi app' : 'No tengo mi teléfono: usar un código de respaldo' }}
        </button>
        <button type="button" class="enlace" (click)="volver()">Volver al inicio de sesión</button>
      </form>
    </main>
  `,
  styles: [`
    :host {
      --navy: #0b1020;
      --navy-2: #0f1629;
      --navy-3: #141c33;
      --surface: #1a2340;
      --surface-2: #131a30;
      --line: #28324f;
      --line-2: #36426a;
      --green: #10b981;
      --green-d: #0d9668;
      --green-l: #34d399;
      --ink: #e8ecf6;
      --muted: #8c97b8;
      display: block;
      min-height: 100vh;
      min-height: 100dvh;
      background:
        linear-gradient(rgba(140,151,184,.06) 1px, transparent 1px) 0 0 / 44px 44px,
        linear-gradient(90deg, rgba(140,151,184,.06) 1px, transparent 1px) 0 0 / 44px 44px,
        linear-gradient(160deg, var(--navy) 0%, var(--navy-2) 55%, var(--navy-3) 100%);
      font-family: 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif;
      color: var(--ink);
    }
    * { box-sizing: border-box; }
    .caja { min-height: 100vh; min-height: 100dvh; display: grid; place-items: center; padding: clamp(14px, 4vw, 24px); }
    .card {
      width: min(400px, 100%); display: flex; flex-direction: column; gap: 14px;
      padding: clamp(22px, 5vw, 32px); text-align: center;
      background: var(--surface); border: 1px solid var(--line); border-radius: 20px;
      box-shadow: 0 30px 70px -30px rgb(0 0 0 / .65);
    }
    .logo {
      display: grid; place-items: center; width: 48px; height: 48px; margin: 0 auto;
      border-radius: 14px; color: #04201a; font-weight: 700; font-size: 1.3rem;
      background: linear-gradient(135deg, var(--green-l), var(--green-d));
      box-shadow: 0 10px 22px rgba(16,185,129,.3);
    }
    h1 { margin: 0; font-size: clamp(1.15rem, 4.5vw, 1.35rem); letter-spacing: -.01em; color: var(--ink); }
    .sub { margin: 0; color: var(--muted); font-size: .92rem; line-height: 1.5; }
    .codigo {
      width: 100%; min-width: 0; height: 56px; padding: 0 14px; text-align: center; letter-spacing: .3em;
      font: inherit; font-size: 1.5rem; font-weight: 600; color: var(--ink);
      background: var(--surface-2); border: 1px solid var(--line-2); border-radius: 12px;
      transition: border-color .2s, box-shadow .2s;
    }
    .codigo::placeholder { color: #5d6a91; }
    .codigo:focus { outline: none; border-color: var(--green); box-shadow: 0 0 0 4px rgba(16,185,129,.18); }
    .error {
      margin: 0; padding: 10px 12px; border-radius: 10px;
      background: rgba(248,113,113,.1); border: 1px solid rgba(248,113,113,.35);
      color: #fca5a5; font-size: .88rem;
    }
    .btn {
      height: 46px; border: 0; border-radius: 12px; color: #04201a; font: inherit; font-weight: 700; cursor: pointer;
      background: linear-gradient(100deg, var(--green-d) 0%, var(--green) 50%, var(--green-l) 100%);
      box-shadow: 0 10px 22px rgba(16,185,129,.25);
      transition: transform .2s, box-shadow .2s;
    }
    .btn:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 14px 28px rgba(16,185,129,.38); }
    .btn:active:not(:disabled) { transform: scale(.98); }
    .btn:disabled { opacity: .5; cursor: not-allowed; box-shadow: none; }
    .enlace { border: 0; background: none; color: var(--green-l); font: inherit; font-size: .88rem; font-weight: 600; cursor: pointer; padding: 4px; }
    .enlace:hover { text-decoration: underline; text-underline-offset: 3px; }
    .enlace:last-of-type { color: var(--muted); }
    .enlace:last-of-type:hover { color: var(--ink); }
    .btn:focus-visible, .enlace:focus-visible { outline: 3px solid rgba(52,211,153,.7); outline-offset: 2px; border-radius: 8px; }

    @media (max-width: 380px) {
      .codigo { font-size: 1.25rem; letter-spacing: .2em; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { transition-duration: .001ms !important; }
    }
  `],
})
export class VerificarPage implements OnInit {
  private readonly auth: AuthService = inject(AuthService);
  private readonly router: Router = inject(Router);

  readonly codigo = signal<string>('');
  readonly respaldo = signal<boolean>(false);
  readonly error = signal<string>('');
  readonly ocupado = signal<boolean>(false);

  ngOnInit(): void {
    // Sin comprobante (por ejemplo, tras recargar la página) no hay nada que verificar
    if (!this.auth.ticket2fa()) void this.router.navigate(['/login']);
  }

  alternar(): void { this.respaldo.update((v) => !v); this.codigo.set(''); this.error.set(''); }
  volver(): void { this.auth.ticket2fa.set(null); void this.router.navigate(['/login']); }

  enviar(ev: Event): void {
    ev.preventDefault();
    if (this.ocupado() || this.codigo().trim().length < 6) return;
    this.ocupado.set(true);
    this.error.set('');
    this.auth.verificar2fa(this.codigo().trim()).subscribe({
      next: () => { this.ocupado.set(false); void this.router.navigate(['/']); },
      error: (e: HttpErrorResponse) => {
        this.ocupado.set(false);
        this.codigo.set('');
        const d = e.error?.detail;
        this.error.set(typeof d === 'string' ? d : 'No se pudo conectar con el servidor');
      },
    });
  }
}