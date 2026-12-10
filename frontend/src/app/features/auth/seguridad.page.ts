import { ChangeDetectionStrategy, Component, Injectable, OnInit, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable } from 'rxjs';
import { API } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { IconComponent } from '../../shared/icon.component';

interface Estado2fa { activo: boolean; respaldo_restantes: number; exigido: boolean; }
interface Preparado { secreto: string; qr: string; }
type Modo = 'ninguno' | 'clave' | 'qr' | 'codigos' | 'desactivar' | 'regenerar';

@Injectable({ providedIn: 'root' })
export class DosPasosService {
  private readonly http: HttpClient = inject(HttpClient);
  private readonly base = `${API}/auth/2fa`;
  estado(): Observable<Estado2fa> { return this.http.get<Estado2fa>(`${this.base}/estado`); }
  preparar(clave: string): Observable<Preparado> { return this.http.post<Preparado>(`${this.base}/preparar`, { clave }); }
  activar(codigo: string): Observable<{ codigos: string[] }> { return this.http.post<{ codigos: string[] }>(`${this.base}/activar`, { codigo }); }
  desactivar(clave: string, codigo: string): Observable<unknown> { return this.http.post(`${this.base}/desactivar`, { clave, codigo }); }
  respaldo(clave: string, codigo: string): Observable<{ codigos: string[] }> {
    return this.http.post<{ codigos: string[] }>(`${this.base}/respaldo`, { clave, codigo });
  }
}

@Component({
  selector: 'app-seguridad',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <header class="cab">
        <div>
          <span class="eyebrow">Cuenta</span>
          <h2>Seguridad</h2>
          <p class="sub">Protege tu acceso con un código que solo tu teléfono puede generar.</p>
        </div>
      </header>

      @if (debe()) {
        <p class="error"><app-icon name="alert" [size]="18" /> Tu rol exige la verificación en dos pasos. Actívala para seguir usando la plataforma.</p>
      }
      @if (mensaje()) { <p class="ok"><app-icon name="circle-check" [size]="18" /> {{ mensaje() }}</p> }
      @if (error()) { <p class="error"><app-icon name="alert" [size]="18" /> {{ error() }}</p> }

      @if (estado(); as e) {
        <section class="card">
          <div class="fila">
            <div class="grande">
              <h3>Verificación en dos pasos</h3>
              <p class="nota">Además de tu clave, se pide un código de 6 dígitos de tu app (Google Authenticator, Microsoft Authenticator, Authy…).</p>
            </div>
            <span class="estado" [class.ok]="e.activo">{{ e.activo ? 'Activada' : 'Desactivada' }}</span>
          </div>

          @switch (modo()) {
            @case ('ninguno') {
              @if (!e.activo) {
                <div class="fila acciones"><button type="button" class="btn primary" (click)="empezar()"><app-icon name="lock" [size]="16" /> Activar verificación</button></div>
              } @else {
                <p class="nota">Te quedan <b>{{ e.respaldo_restantes }}</b> códigos de respaldo sin usar.@if (e.exigido) { Es obligatoria para tu rol. }</p>
                <div class="fila acciones">
                  <button type="button" class="btn" (click)="abrir('regenerar')">Generar códigos de respaldo nuevos</button>
                  @if (!e.exigido) { <button type="button" class="btn peligro" (click)="abrir('desactivar')">Desactivar</button> }
                </div>
              }
            }

            @case ('clave') {
              <h4>1. Confirma tu clave</h4>
              <label>Tu clave actual <input type="password" autocomplete="current-password" [value]="clave()" (input)="clave.set($any($event.target).value)" /></label>
              <div class="fila acciones">
                <button type="button" class="btn" (click)="cancelar()">Cancelar</button>
                <button type="button" class="btn primary" [disabled]="ocupado() || !clave()" (click)="preparar()">Continuar</button>
              </div>
            }

            @case ('qr') {
              <h4>2. Escanea el código con tu app</h4>
              <div class="qr-caja">
                <img [src]="qr()" alt="Código QR para tu app de autenticación" width="200" height="200" />
                <div class="qr-txt">
                  <p class="nota">¿No puedes escanear? En tu app elige "Ingresar clave de configuración" y escribe:</p>
                  <code class="secreto">{{ secreto() }}</code>
                </div>
              </div>
              <h4>3. Escribe el código que muestra la app</h4>
              <label>Código de 6 dígitos
                <input inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" [value]="codigo()" (input)="codigo.set($any($event.target).value)" />
              </label>
              <div class="fila acciones">
                <button type="button" class="btn" (click)="cancelar()">Cancelar</button>
                <button type="button" class="btn primary" [disabled]="ocupado() || codigo().trim().length < 6" (click)="activar()">Activar</button>
              </div>
            }

            @case ('codigos') {
              <h4>Guarda tus códigos de respaldo</h4>
              <p class="nota">Cada código sirve <b>una sola vez</b> y es tu salida si pierdes el teléfono. <b>No se vuelven a mostrar.</b> Guárdalos en un lugar seguro (un gestor de claves o impresos), no en el mismo teléfono.</p>
              <div class="codigos">@for (c of codigosRespaldo(); track c) { <code>{{ c }}</code> }</div>
              <div class="fila acciones">
                <button type="button" class="btn" (click)="copiar()">Copiar</button>
                <button type="button" class="btn" (click)="descargar()">Descargar .txt</button>
              </div>
              <label class="chk"><input type="checkbox" [checked]="guardados()" (change)="guardados.set($any($event.target).checked)" /> Ya guardé mis códigos de respaldo</label>
              <div class="fila acciones"><button type="button" class="btn primary" [disabled]="!guardados()" (click)="terminar()">Listo</button></div>
            }

            @case ('desactivar') {
              <h4>Desactivar la verificación en dos pasos</h4>
              <p class="nota">Por seguridad se cerrará tu sesión y tendrás que entrar de nuevo.</p>
              <div class="grid2">
                <label>Tu clave actual <input type="password" autocomplete="current-password" [value]="clave()" (input)="clave.set($any($event.target).value)" /></label>
                <label>Código de tu app o de respaldo <input autocomplete="one-time-code" maxlength="12" [value]="codigo()" (input)="codigo.set($any($event.target).value)" /></label>
              </div>
              <div class="fila acciones">
                <button type="button" class="btn" (click)="cancelar()">Cancelar</button>
                <button type="button" class="btn peligro" [disabled]="ocupado() || !clave() || codigo().trim().length < 6" (click)="desactivar()">Desactivar</button>
              </div>
            }

            @case ('regenerar') {
              <h4>Generar códigos de respaldo nuevos</h4>
              <p class="nota">Los códigos anteriores dejan de servir.</p>
              <div class="grid2">
                <label>Tu clave actual <input type="password" autocomplete="current-password" [value]="clave()" (input)="clave.set($any($event.target).value)" /></label>
                <label>Código de tu app <input inputmode="numeric" autocomplete="one-time-code" maxlength="7" [value]="codigo()" (input)="codigo.set($any($event.target).value)" /></label>
              </div>
              <div class="fila acciones">
                <button type="button" class="btn" (click)="cancelar()">Cancelar</button>
                <button type="button" class="btn primary" [disabled]="ocupado() || !clave() || codigo().trim().length < 6" (click)="regenerar()">Generar</button>
              </div>
            }
          }
        </section>
      }
    </div>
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
      --s-err-bg: rgba(225, 29, 72, .07);
      --s-err-line: rgba(225, 29, 72, .35);
      --s-err-txt: #be123c;
      --s-shadow: 0 18px 40px -28px rgba(15, 22, 41, .35);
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
        --s-err-bg: rgba(248, 113, 113, .1);
        --s-err-line: rgba(248, 113, 113, .35);
        --s-err-txt: #fca5a5;
        --s-shadow: 0 24px 50px -30px rgba(0, 0, 0, .7);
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
      --s-err-bg: rgba(248, 113, 113, .1);
      --s-err-line: rgba(248, 113, 113, .35);
      --s-err-txt: #fca5a5;
      --s-shadow: 0 24px 50px -30px rgba(0, 0, 0, .7);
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
      --s-err-bg: rgba(225, 29, 72, .07);
      --s-err-line: rgba(225, 29, 72, .35);
      --s-err-txt: #be123c;
      --s-shadow: 0 18px 40px -28px rgba(15, 22, 41, .35);
    }

    * { box-sizing: border-box; }

    /* ========== Estructura ========== */
    .wrap { width: 100%; max-width: 860px; margin-inline: auto; padding: clamp(12px, 3vw, 28px); display: flex; flex-direction: column; gap: 14px; }

    /* Cabecera: azul marino con acento verde, igual en claro y oscuro */
    .cab {
      position: relative; overflow: hidden;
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
    .cab > div { position: relative; z-index: 1; }
    .eyebrow { display: inline-block; margin-bottom: 6px; font-size: .72rem; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: #34d399; }
    h2 { margin: 0 0 6px; font-size: clamp(1.35rem, 4.5vw, 1.8rem); letter-spacing: -.015em; color: #ffffff; }
    .sub { margin: 0; color: #b4c0e4; font-size: clamp(.88rem, 2.6vw, .98rem); line-height: 1.5; max-width: 60ch; }

    .card {
      display: flex; flex-direction: column; gap: 14px;
      padding: clamp(16px, 3.5vw, 28px);
      background: var(--s-surface); border: 1px solid var(--s-line); border-radius: 18px;
      box-shadow: var(--s-shadow);
    }
    h3 { margin: 0 0 4px; font-size: clamp(1rem, 3.2vw, 1.12rem); color: var(--s-ink); }
    h4 { margin: 18px 0 8px; font-size: clamp(.95rem, 3vw, 1.02rem); color: var(--s-ink); }
    .nota { margin: 0; color: var(--s-muted); font-size: .9rem; line-height: 1.55; }
    .nota b { color: var(--s-ink); }

    .fila { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .grande { flex: 1 1 260px; min-width: 0; }
    .acciones { align-items: center; justify-content: flex-end; margin-top: 4px; }

    .estado {
      flex: none; padding: 5px 12px; border-radius: 999px; font-size: .8rem; font-weight: 700; white-space: nowrap;
      background: var(--s-surface-2); border: 1px solid var(--s-line-2); color: var(--s-muted);
    }
    .estado.ok { background: var(--s-ok-bg); border-color: var(--s-ok-line); color: var(--s-ok-txt); }

    /* ========== Mensajes ========== */
    p.error, p.ok {
      display: flex; align-items: flex-start; gap: 9px; margin: 0; padding: 11px 14px;
      border-radius: 12px; font-size: .9rem; font-weight: 600; line-height: 1.45;
    }
    p.error app-icon, p.ok app-icon { flex: none; margin-top: 1px; }
    p.error { background: var(--s-err-bg); border: 1px solid var(--s-err-line); color: var(--s-err-txt); }
    p.ok { background: var(--s-ok-bg); border: 1px solid var(--s-ok-line); color: var(--s-ok-txt); }

    /* ========== Formularios ========== */
    label { display: flex; flex-direction: column; gap: 7px; font-size: .86rem; font-weight: 700; color: var(--s-ink); }
    input:not([type='checkbox']) {
      width: 100%; min-width: 0; min-height: 46px; padding: 11px 14px;
      font: inherit; font-size: 16px; font-weight: 500; color: var(--s-ink);
      background: var(--s-surface-2); border: 1.5px solid var(--s-line-2); border-radius: 12px;
      transition: border-color .2s, box-shadow .2s, background .2s;
    }
    input::placeholder { color: var(--s-muted); opacity: .7; }
    input:not([type='checkbox']):focus {
      outline: none; border-color: var(--s-accent); background: var(--s-surface);
      box-shadow: 0 0 0 4px rgba(16, 185, 129, .18);
    }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }

    /* ========== Botones ========== */
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      min-height: 44px; padding: 10px 18px;
      font: inherit; font-size: .92rem; font-weight: 700; line-height: 1.2; text-align: center;
      color: var(--s-ink); background: var(--s-surface-2);
      border: 1.5px solid var(--s-line-2); border-radius: 12px; cursor: pointer;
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
    .btn.peligro { color: var(--s-err-txt); background: var(--s-err-bg); border-color: var(--s-err-line); }
    .btn.peligro:hover:not(:disabled) { background: var(--s-err-bg); border-color: var(--s-err-txt); }
    .btn:focus-visible, input:focus-visible, .chk:focus-within { outline: 3px solid rgba(52, 211, 153, .6); outline-offset: 2px; }

    /* ========== QR y códigos ========== */
    .qr-caja {
      display: flex; gap: clamp(14px, 3vw, 22px); align-items: center; flex-wrap: wrap;
      padding: clamp(12px, 3vw, 18px);
      background: var(--s-surface-2); border: 1px solid var(--s-line); border-radius: 14px;
    }
    .qr-caja img { width: min(200px, 100%); height: auto; aspect-ratio: 1; border-radius: 10px; background: #fff; padding: 6px; border: 1px solid var(--s-line); }
    .qr-txt { flex: 1 1 220px; min-width: 0; }
    .secreto {
      display: block; margin-top: 8px; padding: 10px 12px; border-radius: 10px;
      background: var(--s-surface); border: 1px dashed var(--s-line-2); color: var(--s-ink);
      font-size: .95rem; letter-spacing: .08em; word-break: break-all; user-select: all;
    }
    .codigos { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; margin: 12px 0; }
    .codigos code {
      padding: 10px 12px; text-align: center; border-radius: 10px;
      background: var(--s-surface-2); border: 1px solid var(--s-line); color: var(--s-ink);
      font-size: .98rem; font-weight: 600; letter-spacing: .08em; word-break: break-all;
    }
    .chk { display: flex; flex-direction: row; align-items: center; gap: 10px; margin-top: 8px; font-weight: 600; cursor: pointer; border-radius: 8px; }
    .chk input { flex: none; width: 20px; height: 20px; accent-color: var(--s-accent); }

    /* ========== Responsive ========== */
    @media (max-width: 640px) {
      .grid2 { grid-template-columns: 1fr; }
      .acciones { flex-direction: column-reverse; align-items: stretch; }
      .acciones .btn { width: 100%; }
      .qr-caja { justify-content: center; text-align: center; }
      .qr-caja img { max-width: 220px; }
    }
    @media (max-width: 400px) {
      .card, .cab { border-radius: 14px; }
      .codigos { grid-template-columns: 1fr 1fr; }
      .estado { font-size: .75rem; padding: 4px 10px; }
    }
    @media (min-width: 1100px) {
      .wrap { max-width: 920px; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { transition-duration: .001ms !important; }
    }
  `],
})
export class SeguridadPage implements OnInit {
  private readonly api: DosPasosService = inject(DosPasosService);
  private readonly router: Router = inject(Router);
  readonly auth: AuthService = inject(AuthService);

  readonly estado = signal<Estado2fa | null>(null);
  readonly modo = signal<Modo>('ninguno');
  readonly clave = signal<string>('');
  readonly codigo = signal<string>('');
  readonly qr = signal<string>('');
  readonly secreto = signal<string>('');
  readonly codigosRespaldo = signal<string[]>([]);
  readonly guardados = signal<boolean>(false);
  readonly mensaje = signal<string>('');
  readonly error = signal<string>('');
  readonly ocupado = signal<boolean>(false);
  readonly debe = computed<boolean>(() => this.auth.usuario()?.debe_activar_2fa === true);

  ngOnInit(): void { this.cargar(); }

  private cargar(): void {
    this.api.estado().subscribe({ next: (e) => this.estado.set(e), error: (er: HttpErrorResponse) => this.fallo(er) });
  }

  private fallo(e: HttpErrorResponse): void {
    this.mensaje.set('');
    this.ocupado.set(false);
    const d = e.error?.detail;
    this.error.set(typeof d === 'string' ? d : 'No se pudo conectar con el servidor');
  }

  private limpiar(): void { this.clave.set(''); this.codigo.set(''); this.error.set(''); }
  empezar(): void { this.limpiar(); this.mensaje.set(''); this.modo.set('clave'); }
  abrir(m: Modo): void { this.limpiar(); this.mensaje.set(''); this.modo.set(m); }
  cancelar(): void { this.limpiar(); this.modo.set('ninguno'); }

  preparar(): void {
    this.ocupado.set(true);
    this.error.set('');
    this.api.preparar(this.clave()).subscribe({
      next: (r) => { this.ocupado.set(false); this.qr.set(r.qr); this.secreto.set(r.secreto); this.clave.set(''); this.modo.set('qr'); },
      error: (e: HttpErrorResponse) => this.fallo(e),
    });
  }

  activar(): void {
    this.ocupado.set(true);
    this.error.set('');
    this.api.activar(this.codigo().trim()).subscribe({
      next: (r) => {
        this.ocupado.set(false); this.codigo.set(''); this.qr.set(''); this.secreto.set('');
        this.codigosRespaldo.set(r.codigos); this.guardados.set(false); this.modo.set('codigos');
      },
      error: (e: HttpErrorResponse) => this.fallo(e),
    });
  }

  regenerar(): void {
    this.ocupado.set(true);
    this.error.set('');
    this.api.respaldo(this.clave(), this.codigo().trim()).subscribe({
      next: (r) => { this.ocupado.set(false); this.limpiar(); this.codigosRespaldo.set(r.codigos); this.guardados.set(false); this.modo.set('codigos'); },
      error: (e: HttpErrorResponse) => this.fallo(e),
    });
  }

  desactivar(): void {
    this.ocupado.set(true);
    this.error.set('');
    this.api.desactivar(this.clave(), this.codigo().trim()).subscribe({
      next: () => { this.ocupado.set(false); this.auth.salir(); void this.router.navigate(['/login']); },
      error: (e: HttpErrorResponse) => this.fallo(e),
    });
  }

  async copiar(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.codigosRespaldo().join('\n'));
      this.error.set(''); this.mensaje.set('Códigos copiados');
    } catch {
      this.mensaje.set(''); this.error.set('No se pudo copiar. Usa "Descargar .txt".');
    }
  }

  descargar(): void {
    const texto = `Códigos de respaldo (cada uno sirve una sola vez)\nCuenta: ${this.auth.usuario()?.usuario ?? ''}\n\n${this.codigosRespaldo().join('\n')}\n`;
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'codigos-respaldo.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  terminar(): void {
    this.codigosRespaldo.set([]);
    this.modo.set('ninguno');
    const eraObligatoria = this.debe();
    this.auth.refrescar().subscribe({
      next: () => {
        this.cargar();
        this.error.set('');
        this.mensaje.set('Verificación en dos pasos activada');
        if (eraObligatoria) void this.router.navigate(['/']);
      },
      error: () => this.cargar(),
    });
  }
}