import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TiempoRealService } from '../../core/tiempo-real.service';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../../core/auth.service';
import { CarritoService, ModoPlan } from '../../core/carrito.service';
import { IconComponent } from '../../shared/icon.component';
import { OrdenCreada } from '../publico/checkout.service';
import { firstValueFrom } from 'rxjs';
import { pagarConCulqi } from '../publico/culqi';
import { CatalogoPub, PlanPub, PublicoService, ServicioPub } from '../publico/publico.service';
import { PedidoWhatsappComponent } from '../publico/pedido-whatsapp.component';
import { CuentaService, MiCuenta, SuscripcionCuenta } from './cuenta.service';
import { MisServiciosComponent } from './mis-servicios.component';

interface Modo { modo: ModoPlan; label: string; monto: number; }

const NOMBRE_MODULO: Record<string, string> = {
  perucompras: 'Perú Compras', mayor: 'Contratos Mayores', menor: 'Contratos Menores',
};
const ESTADO_PEDIDO: Record<string, string> = {
  nuevo: 'Recibido', en_curso: 'En curso', entregado: 'Entregado', cancelado: 'Cancelado',
};

@Component({
  selector: 'app-cuenta',
  imports: [PedidoWhatsappComponent, IconComponent, MisServiciosComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      @if (aviso()) {
        <p class="banner ok" role="status"><app-icon name="circle-check" [size]="18" /> {{ aviso() }}</p>
      }
      @if (error()) {
        <p class="banner bad" role="alert"><app-icon name="alert" [size]="18" /> {{ error() }}</p>
      }

      @if (datos(); as d) {
        @let e = d.empresa;

        <!-- ================= CABECERA ================= -->
        <header class="cab">
          <div class="ident">
            <span class="av"><app-icon [name]="esEmpresa() ? 'building' : 'user'" [size]="26" /></span>
            <div class="id-txt">
              <small class="eyebrow">Mi cuenta</small>
              <h1>{{ e.nombre }}</h1>
              <p>{{ e.doc_tipo }} {{ e.doc_numero }} · {{ e.correo }}</p>
            </div>
          </div>
          <span class="tag">{{ esEmpresa() ? 'Cuenta de empresa' : 'Persona natural' }}</span>
        </header>

        <div class="kpis">
          <div class="kpi">
            <span class="k-ico"><app-icon name="layers" [size]="18" /></span>
            <div><b>{{ activas().length }}</b><small>Suscripciones activas</small></div>
          </div>
          <div class="kpi">
            <span class="k-ico"><app-icon name="calendar" [size]="18" /></span>
            <div><b class="k-txt">{{ proximaTxt() }}</b><small>Próximo vencimiento</small></div>
          </div>
          @if (esEmpresa()) {
            <div class="kpi">
              <span class="k-ico"><app-icon name="users" [size]="18" /></span>
              <div><b>{{ e.usados }} / {{ e.cupo_efectivo }}</b><small>Usuarios en uso</small></div>
            </div>
          }
        </div>

        <div class="layout">
          <!-- ================= COLUMNA PRINCIPAL ================= -->
          <div class="main">

            <!-- Mis suscripciones -->
            <section class="bloque">
              <div class="b-cab">
                <h2><span class="h-ico"><app-icon name="package" [size]="16" /></span> Mis suscripciones <span class="cnt">{{ suscripciones().length }}</span></h2>
              </div>
              @if (!suscripciones().length) {
                <div class="vacio">
                  <app-icon name="package" [size]="30" />
                  <p>Aún no tienes suscripciones. Agrega un plan más abajo.</p>
                </div>
              }
              <div class="subs">
                @for (s of suscripciones(); track s.id) {
                  @let dias = diasRestantes(s.vence_en);
                  <article class="sub" [class.venc]="!s.vigente">
                    <div class="sub-top">
                      <span class="s-ico"><app-icon name="package" [size]="20" /></span>
                      <div class="s-tit">
                        <h3>{{ s.nombre }}</h3>
                        <div class="mods">
                          @for (m of s.modulos; track m) { <span class="chip">{{ nombreModulo(m) }}</span> }
                        </div>
                      </div>
                      <span class="estado" [class.ok]="tono(s) === 'ok'" [class.warn]="tono(s) === 'warn'" [class.bad]="tono(s) === 'bad'">
                        {{ textoEstado(s) }}
                      </span>
                    </div>
                    <div class="meta">
                      <span>{{ s.modo === 'cotizar' ? 'Visualizar y cotizar' : 'Solo visualizar' }}</span>
                      <span>{{ s.periodo === 'anual' ? 'Anual' : 'Mensual' }}</span>
                    </div>
                    <div class="barra" [class.warn]="tono(s) === 'warn'" [class.bad]="tono(s) === 'bad'"><span [style.width.%]="progreso(s)"></span></div>
                    <p class="vence">
                      @if (s.vigente) {
                        Vence el {{ fecha(s.vence_en) }} · quedan {{ dias }} {{ dias === 1 ? 'día' : 'días' }}
                      } @else {
                        Venció el {{ fecha(s.vence_en) }}
                      }
                    </p>
                    <div class="acciones">
                      @if (puedeRenovar(s)) {
                        <button type="button" class="btn" [class.sel]="enRenovar(s)" (click)="renovar(s)">
                          <app-icon [name]="enRenovar(s) ? 'check' : 'refresh'" [size]="15" />
                          {{ enRenovar(s) ? 'En tu pedido' : 'Renovar · ' + soles(precioSub(s, s.modo)) }}
                        </button>
                      } @else {
                        <small class="muted">Este plan ya no está a la venta. Escríbenos para renovarlo.</small>
                      }
                      @if (puedeMejorar(s)) {
                        <button type="button" class="btn" [class.sel]="enMejora(s)" (click)="mejorar(s)">
                          <app-icon [name]="enMejora(s) ? 'check' : 'arrow-up-right'" [size]="15" />
                          {{ enMejora(s) ? 'En tu pedido' : 'Mejorar a cotizar · ' + soles(precioSub(s, 'cotizar')) }}
                        </button>
                      }
                    </div>
                  </article>
                }
              </div>
            </section>

            <!-- Mis servicios -->
            <app-mis-servicios />

            <!-- Ampliar mi cuenta -->
            <section class="bloque">
              <div class="b-cab">
                <h2><span class="h-ico"><app-icon name="plus" [size]="16" /></span> Ampliar mi cuenta</h2>
                <div class="seg" role="group" aria-label="Periodo de cobro">
                  <button type="button" [class.on]="carrito.periodo() === 'mensual'" (click)="carrito.periodo.set('mensual')">Mensual</button>
                  <button type="button" [class.on]="carrito.periodo() === 'anual'" (click)="carrito.periodo.set('anual')">Anual</button>
                </div>
              </div>
              <p class="ayuda">Todo lo que elijas se paga junto, en un solo cobro, por el periodo seleccionado.</p>

              @if (disponibles().length) {
                <h3 class="sub-t">Planes disponibles</h3>
                <div class="grid">
                  @for (p of disponibles(); track p.id) {
                    <article class="plan">
                      <div class="p-top">
                        <span class="s-ico"><app-icon name="layers" [size]="18" /></span>
                        <div><h4>{{ p.nombre }}</h4><small>{{ p.subtitulo }}</small></div>
                      </div>
                      <div class="mods">
                        @for (m of p.modulos; track m) { <span class="chip">{{ nombreModulo(m) }}</span> }
                      </div>
                      @for (m of modos(p); track m.modo) {
                        <button type="button" class="opcion" [class.sel]="carrito.enCarrito(p.id, m.modo)" (click)="carrito.alternarPlan(p.id, m.modo)">
                          <span class="o-t">{{ m.label }}</span>
                          <span class="o-p">{{ soles(m.monto) }}<small>/{{ carrito.periodo() === 'anual' ? 'año' : 'mes' }}</small></span>
                          <app-icon [name]="carrito.enCarrito(p.id, m.modo) ? 'check' : 'plus'" [size]="16" />
                        </button>
                      }
                    </article>
                  }
                </div>
              }

              @if (serviciosVenta().length) {
                <h3 class="sub-t">Servicios personalizados</h3>
                <ul class="srv">
                  @for (s of serviciosVenta(); track s.id) {
                    <li>
                      <span class="s-ico"><app-icon name="file" [size]="18" /></span>
                      <div class="srv-t"><b>{{ s.nombre }}</b><small>{{ s.categoria }}</small></div>
                      <span class="o-p">{{ soles(s.precio ?? 0) }}</span>
                      <button type="button" class="btn" [class.sel]="carrito.servicios().includes(s.id)" (click)="carrito.alternarServicio(s.id)">
                        <app-icon [name]="carrito.servicios().includes(s.id) ? 'check' : 'plus'" [size]="15" />
                        {{ carrito.servicios().includes(s.id) ? 'Agregado' : 'Agregar' }}
                      </button>
                    </li>
                  }
                </ul>
              }

              @if (esEmpresa()) {
                <h3 class="sub-t">Usuarios adicionales</h3>
                <div class="extras">
                  <div class="e-info">
                    <span class="s-ico"><app-icon name="users" [size]="18" /></span>
                    <div><b>Total de usuarios adicionales</b><small>{{ extrasTxt() }}</small></div>
                  </div>
                  <div class="step">
                    <button type="button" aria-label="Quitar uno" [disabled]="carrito.extras() === 0" (click)="cambiarExtras(-1)">
                      <app-icon name="minus" [size]="16" />
                    </button>
                    <input type="number" min="0" max="200" aria-label="Usuarios adicionales" [disabled]="precioExtraUnit() === 0" [value]="carrito.extras()"
                           (input)="setExtras($any($event.target).value)" />
                    <button type="button" aria-label="Agregar uno" [disabled]="precioExtraUnit() === 0" (click)="cambiarExtras(1)">
                      <app-icon name="plus" [size]="16" />
                    </button>
                  </div>
                </div>
              }

              @if (!disponibles().length && !serviciosVenta().length && !esEmpresa()) {
                <p class="muted">Por ahora no hay nada más para agregar a tu cuenta.</p>
              }
            </section>
          </div>

          <!-- ================= COLUMNA LATERAL: HISTORIAL ================= -->
          <aside class="lado" aria-label="Historial">
            <section class="bloque hist">
              <div class="b-cab">
                <h2><span class="h-ico"><app-icon name="receipt" [size]="16" /></span> Historial</h2>
              </div>
              <div class="seg full" role="tablist" aria-label="Tipo de historial">
                <button type="button" role="tab" [attr.aria-selected]="hist() === 'compras'" [class.on]="hist() === 'compras'" (click)="hist.set('compras')">
                  Compras <span class="n">{{ d.ordenes.length }}</span>
                </button>
                <button type="button" role="tab" [attr.aria-selected]="hist() === 'servicios'" [class.on]="hist() === 'servicios'" (click)="hist.set('servicios')">
                  Servicios <span class="n">{{ d.pedidos.length }}</span>
                </button>
              </div>

              @if (hist() === 'compras') {
                <div class="lista">
                  @for (o of d.ordenes; track o.id) {
                    <article class="fila">
                      <span class="f-ico"><app-icon name="receipt" [size]="16" /></span>
                      <div class="f-body">
                        <div class="f-top"><b>{{ soles(o.total) }}</b><small>{{ fechaHora(o.pagado_en ?? o.creado_en) }}</small></div>
                        <ul>
                          @for (i of o.items; track $index) { <li>{{ i.descripcion }}</li> }
                        </ul>
                        @if (o.estado === 'error_aprovision') {
                          <small class="warn-t">Recibimos tu pago y estamos activándolo.</small>
                        }
                      </div>
                    </article>
                  } @empty {
                    <div class="vacio sm"><app-icon name="receipt" [size]="24" /><p>Todavía no hay compras.</p></div>
                  }
                </div>
              } @else {
                <div class="lista">
                  @for (p of d.pedidos; track p.id) {
                    <article class="fila">
                      <span class="f-ico"><app-icon name="inbox" [size]="16" /></span>
                      <div class="f-body">
                        <div class="f-top">
                          <b>{{ p.servicio_nombre }}</b>
                          <span class="chip t-{{ tonoPedido(p.estado) }}">{{ estadoPedido(p.estado) }}</span>
                        </div>
                        <small>{{ fechaHora(p.creado_en) }}</small>
                      </div>
                    </article>
                  } @empty {
                    <div class="vacio sm"><app-icon name="inbox" [size]="24" /><p>Todavía no hay servicios solicitados.</p></div>
                  }
                </div>
              }
            </section>
          </aside>
        </div>
      } @else if (!error()) {
        <div class="skel" role="status" aria-live="polite" aria-label="Cargando tu cuenta">
          <i class="sk h"></i><i class="sk k"></i><i class="sk b"></i>
        </div>
      }
    </div>

    <!-- ================= BARRA DEL PEDIDO ================= -->
    @if (carrito.cantidad() > 0 && !orden()) {
      <div class="pedido" role="region" aria-label="Tu pedido">
        <div class="p-info">
          <b>{{ carrito.cantidad() }}</b> {{ carrito.cantidad() === 1 ? 'elemento' : 'elementos' }}
          <span class="sep"></span>
          <b>{{ soles(resumen().total) }}</b>
          @if (!resumen().ok) { <small class="warn-t">Algún elemento no está disponible en este periodo</small> }
        </div>
        <div class="p-acts">
          <button type="button" class="btn ghost" (click)="carrito.vaciar()">Vaciar</button>
          <button type="button" class="btn primary" [disabled]="procesando() || !resumen().ok" (click)="revisar()">
            <app-icon name="credit-card" [size]="16" /> {{ procesando() ? 'Preparando…' : 'Revisar y pagar' }}
          </button>
        </div>
      </div>
    }

    <!-- ================= PAGO ================= -->
    @if (orden(); as o) {
      <div class="overlay" (click)="cancelarPago()">
        <div class="modal" role="dialog" aria-modal="true" aria-label="Confirmar y pagar" (click)="$event.stopPropagation()">
          <header class="m-cab">
            <h3>Confirmar y pagar</h3>
            <button type="button" class="x" aria-label="Cerrar" (click)="cancelarPago()"><app-icon name="x" [size]="18" /></button>
          </header>
          <ul class="m-lineas">
            @for (i of o.items; track $index) {
              <li>
                <span>{{ i.descripcion }}@if (i.cantidad > 1) { × {{ i.cantidad }} }</span>
                <b>{{ soles(i.monto_unit * i.cantidad) }}</b>
              </li>
            }
          </ul>
          <div class="m-total"><span>Total a pagar</span><b>{{ soles(o.total) }}</b></div>

          @if (o.pago.proveedor === 'whatsapp') {
            <app-pedido-whatsapp [codigo]="o.pago.codigo ?? ''" [url]="o.pago.whatsapp_url ?? ''" [orden]="o.orden_id" />
          } @else if (o.pago.proveedor === 'demo') {
            <p class="demo"><app-icon name="alert" [size]="16" /> Modo de prueba: no se cobra nada.</p>
            <div class="m-botones">
              <button type="button" class="btn primary lg" [disabled]="procesando()" (click)="pagarDemo(false)">
                <app-icon name="credit-card" [size]="16" /> Pagar (demo)
              </button>
              <button type="button" class="btn lg" [disabled]="procesando()" (click)="pagarDemo(true)">Simular pago rechazado</button>
            </div>
          } @else {
            <button type="button" class="btn primary lg block" [disabled]="procesando()" (click)="pagarCulqi()">
              <app-icon name="credit-card" [size]="16" /> Pagar con tarjeta
            </button>
            <p class="seguro"><app-icon name="lock" [size]="14" /> Pago seguro. Los datos de tu tarjeta nunca pasan por nuestros servidores.</p>
          }
          @if (modalError()) { <p class="banner bad"><app-icon name="alert" [size]="16" /> {{ modalError() }}</p> }
        </div>
      </div>
    }
  `,
  styles: [`
    /* =====================================================
       Mi cuenta — misma paleta que Contrataciones (verde de marca)
       Tema claro / oscuro: lee data-theme del <html> que pone el shell
       ===================================================== */
    :host {
      --ink: #1b2438; --muted: #6b7589; --line: #e1e7ee; --line-2: #cdd5df;
      --bg: #f3f6f9; --surface: #ffffff; --soft: #f5f7fa; --field: #ffffff; --chip: #ebeff4;
      --pri: #079a5b; --pri-h: #068650; --on-pri: #ffffff;
      --acc: #06b86a; --acc-ink: #04804a; --acc-soft: #e4f7ee;
      --ok: #0a9a5a; --ok-bg: #e3f6ec;
      --info: #2563eb; --info-bg: #e6eefe;
      --warn: #b45f06; --warn-bg: #fff1d6;
      --danger: #d1383a; --danger-bg: #fde8e7;
      --ring: rgb(6 184 106 / .22);
      --veil: rgb(13 21 36 / .55);
      --bar-bg: #1b2438; --bar-ink: #ffffff;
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
      --warn: #f5b04d; --warn-bg: rgb(245 165 36 / .16);
      --danger: #ff8c8e; --danger-bg: rgb(239 68 68 / .16);
      --ring: rgb(6 184 106 / .3);
      --veil: rgb(5 9 18 / .7);
      --bar-bg: #243049; --bar-ink: #e8edf5;
      --sk-a: #1f2a42; --sk-b: #28355a;
      --shadow: 0 1px 2px rgb(0 0 0 / .3);
      --shadow-h: 0 18px 36px -16px rgb(0 0 0 / .75);
    }
    * { box-sizing: border-box; }
    b { font-weight: 700; }
    button { font: inherit; }
    :focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }

    .wrap { width: 100%; max-width: 1680px; margin: 0 auto; padding: clamp(12px, 1.8vw, 28px) clamp(12px, 1.8vw, 28px) 130px; }
    .muted { color: var(--muted); font-size: .86rem; margin: 0; }
    .banner { display: flex; align-items: center; gap: 10px; margin: 0 0 14px; padding: 12px 16px; border-radius: 16px; font-size: .88rem; font-weight: 600; }
    .banner.ok { background: var(--ok-bg); color: var(--ok); }
    .banner.bad { background: var(--danger-bg); color: var(--danger); }

    /* ---------- Cabecera ---------- */
    .cab {
      position: relative; overflow: hidden; display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;
      padding: 20px 24px 20px 28px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow);
    }
    .cab::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 5px; background: linear-gradient(180deg, var(--acc), var(--pri)); }
    .ident { display: flex; align-items: center; gap: 16px; min-width: 0; }
    .av { display: grid; place-items: center; width: 56px; height: 56px; border-radius: 18px; background: var(--acc-soft); color: var(--acc); flex: none; }
    .id-txt { min-width: 0; }
    .eyebrow { display: block; font-size: .7rem; font-weight: 700; text-transform: uppercase; letter-spacing: .14em; color: var(--acc-ink); }
    h1 { margin: 2px 0 2px; font-size: clamp(1.2rem, 2.2vw, 1.55rem); font-weight: 700; letter-spacing: -.02em; line-height: 1.2; overflow-wrap: anywhere; }
    .ident p { margin: 0; color: var(--muted); font-size: .85rem; overflow-wrap: anywhere; }
    .tag { padding: 6px 14px; border-radius: 999px; background: var(--acc-soft); color: var(--acc-ink); font-size: .76rem; font-weight: 700; white-space: nowrap; }

    /* ---------- KPIs ---------- */
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; margin: 12px 0 18px; }
    .kpi { display: flex; align-items: center; gap: 14px; padding: 14px 18px; background: var(--surface); border: 1px solid var(--line); border-radius: 20px; box-shadow: var(--shadow); min-width: 0; }
    .k-ico { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 14px; background: var(--acc-soft); color: var(--acc); flex: none; }
    .kpi b { display: block; font-size: 1.35rem; letter-spacing: -.02em; line-height: 1.2; font-variant-numeric: tabular-nums; }
    .kpi b.k-txt { font-size: .95rem; line-height: 1.3; }
    .kpi small { color: var(--muted); font-size: .78rem; }

    /* ---------- Distribución: principal + lateral ---------- */
    .layout { display: grid; grid-template-columns: minmax(0, 1fr) clamp(310px, 27vw, 410px); gap: 18px; align-items: start; }
    .main { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
    .lado { position: sticky; top: 76px; max-height: calc(100vh - 92px); max-height: calc(100dvh - 92px); overflow-y: auto; scrollbar-width: thin; border-radius: var(--radius); }

    .bloque { padding: 20px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); }
    .b-cab { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
    .b-cab h2 { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 1.05rem; font-weight: 700; letter-spacing: -.01em; }
    .h-ico { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 10px; background: var(--acc-soft); color: var(--acc); flex: none; }
    .cnt { padding: 1px 10px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: .72rem; font-weight: 700; }
    .ayuda { margin: -6px 0 6px; color: var(--muted); font-size: .86rem; line-height: 1.5; }
    .sub-t { display: flex; align-items: center; gap: 8px; margin: 22px 0 12px; font-size: .72rem; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: var(--muted); }
    .sub-t::after { content: ''; flex: 1; height: 1px; background: var(--line); }

    .vacio { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 30px 16px; color: var(--muted); text-align: center; background: var(--soft); border: 1px dashed var(--line-2); border-radius: 18px; }
    .vacio.sm { padding: 22px 12px; }
    .vacio p { margin: 0; font-size: .86rem; }

    /* ---------- Suscripciones y planes ---------- */
    .subs, .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 12px; }
    .sub, .plan {
      display: flex; flex-direction: column; gap: 12px; padding: 16px; background: var(--soft); border: 1px solid var(--line); border-radius: 20px;
      transition: transform .2s, border-color .2s, box-shadow .2s;
    }
    .sub:hover, .plan:hover { transform: translateY(-2px); border-color: var(--line-2); box-shadow: var(--shadow-h); }
    .sub.venc { border-color: color-mix(in srgb, var(--danger) 35%, var(--line)); }
    .sub-top, .p-top { display: flex; align-items: flex-start; gap: 12px; }
    .s-ico { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 12px; background: var(--acc-soft); color: var(--acc); flex: none; }
    .s-tit { flex: 1; min-width: 0; }
    h3 { margin: 0 0 6px; font-size: .98rem; font-weight: 700; overflow-wrap: anywhere; }
    h4 { margin: 0; font-size: .96rem; font-weight: 700; }
    .p-top small { color: var(--muted); }
    .mods { display: flex; gap: 6px; flex-wrap: wrap; }
    .chip { display: inline-block; padding: 3px 11px; border-radius: 999px; background: var(--acc-soft); color: var(--acc-ink); font-size: .7rem; font-weight: 700; white-space: nowrap; }
    .chip.t-info { background: var(--info-bg); color: var(--info); }
    .chip.t-warn { background: var(--warn-bg); color: var(--warn); }
    .chip.t-ok { background: var(--ok-bg); color: var(--ok); }
    .chip.t-bad { background: var(--danger-bg); color: var(--danger); }
    .estado { padding: 4px 12px; border-radius: 999px; font-size: .7rem; font-weight: 700; white-space: nowrap; }
    .estado.ok { background: var(--ok-bg); color: var(--ok); }
    .estado.warn { background: var(--warn-bg); color: var(--warn); }
    .estado.bad { background: var(--danger-bg); color: var(--danger); }
    .meta { display: flex; gap: 8px; flex-wrap: wrap; color: var(--muted); font-size: .8rem; font-weight: 600; }
    .meta span { padding: 3px 10px; border-radius: 999px; background: var(--surface); border: 1px solid var(--line); }
    .barra { height: 6px; border-radius: 999px; background: var(--line); overflow: hidden; }
    .barra span { display: block; height: 100%; border-radius: 999px; background: var(--acc); transition: width .4s ease; }
    .barra.warn span { background: var(--warn); }
    .barra.bad span { background: var(--danger); }
    .vence { margin: 0; font-size: .84rem; color: var(--muted); }
    .acciones { display: flex; gap: 8px; flex-wrap: wrap; margin-top: auto; }
    .acciones .btn { flex: 1 1 auto; }

    /* ---------- Botones ---------- */
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 40px; padding: 0 18px; border-radius: 999px;
      border: 1px solid var(--line-2); background: var(--surface); color: var(--acc-ink); font-size: .84rem; font-weight: 600; cursor: pointer; transition: .15s;
    }
    .btn:hover:not(:disabled) { background: var(--acc-soft); border-color: var(--acc); }
    .btn:disabled { opacity: .5; cursor: not-allowed; }
    .btn.primary { background: var(--pri); border-color: var(--pri); color: var(--on-pri); }
    .btn.primary:hover:not(:disabled) { background: var(--pri-h); border-color: var(--pri-h); }
    .btn.sel { background: var(--acc-soft); border-color: var(--acc); color: var(--acc-ink); }
    .btn.ghost { background: transparent; border-color: rgb(255 255 255 / .28); color: var(--bar-ink); }
    .btn.ghost:hover:not(:disabled) { background: rgb(255 255 255 / .12); border-color: rgb(255 255 255 / .5); }
    .btn.lg { height: 46px; padding: 0 22px; }
    .btn.block { width: 100%; }

    /* Selector segmentado */
    .seg { display: inline-flex; padding: 3px; gap: 2px; background: var(--soft); border: 1px solid var(--line); border-radius: 999px; max-width: 100%; }
    .seg.full { display: flex; margin-bottom: 14px; }
    .seg button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; flex: 1; height: 32px; padding: 0 16px; border: 0; border-radius: 999px; background: transparent; color: var(--muted); font-size: .82rem; font-weight: 600; cursor: pointer; transition: .15s; white-space: nowrap; }
    .seg button:hover:not(.on) { color: var(--ink); }
    .seg button.on { background: var(--pri); color: var(--on-pri); }
    .seg .n { display: inline-grid; place-items: center; min-width: 20px; height: 18px; padding: 0 6px; border-radius: 999px; background: rgb(0 0 0 / .08); font-size: .68rem; font-weight: 800; }
    .seg button.on .n { background: rgb(255 255 255 / .25); }

    /* Opciones de plan */
    .opcion {
      display: grid; grid-template-columns: 1fr auto auto; align-items: center; gap: 12px; padding: 10px 16px; background: var(--surface);
      border: 1px solid var(--line-2); border-radius: 999px; color: inherit; text-align: left; cursor: pointer; transition: .15s;
    }
    .opcion:hover { border-color: var(--acc); }
    .opcion.sel { background: var(--acc-soft); border-color: var(--acc); color: var(--acc-ink); }
    .o-t { font-size: .86rem; font-weight: 600; }
    .o-p { font-weight: 700; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .o-p small { color: var(--muted); font-weight: 500; }

    /* Servicios */
    .srv { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .srv li { display: flex; align-items: center; gap: 12px; padding: 12px 14px; background: var(--soft); border: 1px solid var(--line); border-radius: 18px; flex-wrap: wrap; }
    .srv-t { flex: 1; min-width: 160px; display: flex; flex-direction: column; }
    .srv-t small { color: var(--muted); }

    /* Usuarios adicionales */
    .extras { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 16px; background: var(--soft); border: 1px solid var(--line); border-radius: 20px; flex-wrap: wrap; }
    .e-info { display: flex; align-items: center; gap: 12px; flex: 1; min-width: 240px; }
    .e-info small { display: block; margin-top: 2px; color: var(--muted); line-height: 1.45; }
    .step { display: inline-flex; align-items: center; gap: 2px; padding: 3px; background: var(--surface); border: 1px solid var(--line-2); border-radius: 999px; }
    .step button { display: grid; place-items: center; width: 36px; height: 36px; border: 0; border-radius: 50%; background: var(--soft); color: var(--ink); cursor: pointer; transition: .15s; }
    .step button:hover:not(:disabled) { background: var(--acc-soft); color: var(--acc-ink); }
    .step button:disabled { opacity: .4; cursor: not-allowed; }
    .step input { width: 60px; height: 36px; border: 0; background: transparent; color: var(--ink); text-align: center; font: inherit; font-weight: 700; outline: 0; }

    /* ---------- Historial (columna lateral) ---------- */
    .hist { padding: 18px; }
    .lista { display: flex; flex-direction: column; gap: 8px; }
    .fila { display: flex; gap: 12px; padding: 12px; background: var(--soft); border: 1px solid var(--line); border-radius: 18px; }
    .f-ico { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 12px; background: var(--acc-soft); color: var(--acc); flex: none; }
    .f-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
    .f-top { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .f-top b { font-size: .92rem; overflow-wrap: anywhere; }
    .fila small { color: var(--muted); font-size: .76rem; }
    .fila ul { margin: 4px 0 0; padding-left: 16px; font-size: .82rem; color: var(--muted); line-height: 1.5; }
    .warn-t { color: var(--warn) !important; font-weight: 600; }

    /* ---------- Barra del pedido ---------- */
    .pedido {
      position: fixed; left: 50%; bottom: calc(14px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 40;
      display: flex; align-items: center; gap: 12px 16px; flex-wrap: wrap; width: min(760px, calc(100% - 24px)); padding: 10px 12px 10px 22px;
      background: var(--bar-bg); color: var(--bar-ink); border: 1px solid rgb(255 255 255 / .08); border-radius: 22px; box-shadow: 0 24px 48px -16px rgb(0 0 0 / .55);
      animation: sube .22s ease-out;
    }
    .p-info { flex: 1 1 200px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: .9rem; }
    .p-info .warn-t { color: #fcd34d !important; }
    .sep { width: 1px; height: 16px; background: rgb(255 255 255 / .25); }
    .p-acts { display: flex; gap: 8px; flex: 0 0 auto; }

    /* ---------- Pago ---------- */
    .overlay { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; padding: 16px; background: var(--veil); backdrop-filter: blur(3px); overflow-y: auto; }
    .modal { width: min(480px, 100%); display: flex; flex-direction: column; gap: 14px; padding: 22px; background: var(--surface); border: 1px solid var(--line); border-radius: 26px; box-shadow: 0 30px 70px -20px rgb(0 0 0 / .55); animation: sube .2s ease-out; }
    .m-cab { display: flex; justify-content: space-between; align-items: center; }
    .m-cab h3 { margin: 0; font-size: 1.1rem; }
    .x { display: grid; place-items: center; width: 36px; height: 36px; border: 0; border-radius: 50%; background: none; color: var(--muted); cursor: pointer; transition: .15s; }
    .x:hover { background: var(--chip); color: var(--ink); }
    .m-lineas { list-style: none; margin: 0; padding: 14px; background: var(--soft); border-radius: 18px; display: flex; flex-direction: column; gap: 10px; }
    .m-lineas li { display: flex; justify-content: space-between; gap: 12px; font-size: .88rem; }
    .m-lineas b { white-space: nowrap; font-variant-numeric: tabular-nums; }
    .m-total { display: flex; justify-content: space-between; align-items: baseline; padding: 4px 4px 0; font-size: 1rem; }
    .m-total b { font-size: 1.4rem; letter-spacing: -.01em; }
    .m-botones { display: flex; gap: 10px; flex-wrap: wrap; }
    .m-botones .btn { flex: 1 1 180px; }
    .demo { display: flex; align-items: center; gap: 8px; margin: 0; padding: 10px 14px; border-radius: 14px; background: var(--warn-bg); color: var(--warn); font-size: .84rem; font-weight: 600; }
    .seguro { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--muted); font-size: .78rem; }

    /* ---------- Carga ---------- */
    .skel { display: flex; flex-direction: column; gap: 14px; }
    .sk { display: block; border-radius: var(--radius); background: linear-gradient(100deg, var(--sk-a) 30%, var(--sk-b) 50%, var(--sk-a) 70%) 0 0 / 200% 100%; animation: sh 1.4s infinite; }
    .sk.h { height: 96px; } .sk.k { height: 72px; } .sk.b { height: 340px; }
    @keyframes sh { to { background-position: -200% 0; } }
    @keyframes sube { from { transform: translate(var(--tx, 0), 10px); opacity: 0; } }
    .pedido { --tx: -50%; }

    /* ---------- Responsive ---------- */
    @media (max-width: 1100px) {
      .layout { grid-template-columns: 1fr; }
      .lado { position: static; max-height: none; overflow: visible; }
    }
    @media (max-width: 720px) {
      .cab { padding: 16px 16px 16px 22px; }
      .av { width: 48px; height: 48px; border-radius: 16px; }
      .kpis { grid-template-columns: 1fr 1fr; gap: 8px; }
      .kpi { padding: 12px 14px; gap: 10px; }
      .bloque { padding: 16px; }
      .b-cab .seg { width: 100%; }
      .b-cab .seg button { flex: 1; }
      .pedido { padding: 10px 12px 12px; border-radius: 20px; }
      .p-acts { width: 100%; }
      .p-acts .btn { flex: 1; }
    }
    @media (max-width: 520px) {
      .kpis { grid-template-columns: 1fr; }
      .subs, .grid { grid-template-columns: 1fr; }
      .overlay { padding: 0; place-items: end center; }
      .modal { width: 100%; border-radius: 26px 26px 0 0; padding: 20px 16px calc(18px + env(safe-area-inset-bottom)); }
      .srv li .btn { width: 100%; }
    }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
  `],
})
export class CuentaPage implements OnInit {
  private readonly api: CuentaService = inject(CuentaService);
  private readonly publico: PublicoService = inject(PublicoService);
  private readonly auth: AuthService = inject(AuthService);
  readonly carrito: CarritoService = inject(CarritoService);
  private readonly rt: TiempoRealService = inject(TiempoRealService);
  private readonly destroyRef: DestroyRef = inject(DestroyRef);

  readonly datos = signal<MiCuenta | null>(null);
  readonly cat = signal<CatalogoPub | null>(null);
  readonly orden = signal<OrdenCreada | null>(null);
  readonly procesando = signal<boolean>(false);
  readonly error = signal<string>('');
  readonly aviso = signal<string>('');
  readonly modalError = signal<string>('');
  /** Pestaña del historial (solo interfaz). */
  readonly hist = signal<'compras' | 'servicios'>('compras');

  readonly esEmpresa = computed<boolean>(() => this.datos()?.empresa.tipo === 'empresa');
  readonly suscripciones = computed<SuscripcionCuenta[]>(() => this.datos()?.suscripciones ?? []);
  readonly activas = computed<SuscripcionCuenta[]>(() => this.suscripciones().filter((s) => s.vigente));

  readonly proximaTxt = computed<string>(() => {
    const v = this.activas().map((s) => s.vence_en).sort()[0];
    return v ? `${this.fecha(v)} · ${this.diasTxt(v)}` : 'Sin suscripciones activas';
  });

  /** Planes de mis suscripciones vigentes (sirven para saber el precio de usuarios adicionales). */
  readonly planesActivos = computed<PlanPub[]>(() => {
    const c = this.cat();
    if (!c) return [];
    const ids = new Set(this.activas().map((s) => s.plan_id));
    return c.planes.filter((p) => ids.has(p.id));
  });

  /** Planes a la venta que aún no tengo y que tienen precio para mi tipo de cuenta y periodo. */
  readonly disponibles = computed<PlanPub[]>(() => {
    const c = this.cat();
    if (!c) return [];
    const mios = new Set(this.suscripciones().map((s) => s.plan_id));
    return c.planes.filter((p) => !mios.has(p.id) && this.modos(p).length > 0);
  });

  readonly serviciosVenta = computed<ServicioPub[]>(() => (this.cat()?.servicios ?? []).filter((s) => s.precio !== null));

  readonly resumen = computed(() => {
    const c = this.cat();
    return c ? this.carrito.resumen(c, this.planesActivos()) : { lineas: [], total: 0, ok: false };
  });

  readonly extrasTxt = computed<string>(() => {
    const e = this.datos()?.empresa;
    const unit = this.precioExtraUnit();
    const per = this.carrito.periodo() === 'anual' ? 'año' : 'mes';
    if (unit === 0) return 'Tus planes actuales no ofrecen usuarios adicionales en este periodo.';
    const base = `${this.soles(unit)} por usuario y por ${per}. `;
    if (e?.extras_vigentes && e.extras_vence_en) {
      return `${base}Tienes ${e.usuarios_extra} adicionales vigentes hasta el ${this.fecha(e.extras_vence_en)}. Elige el total que necesitas.`;
    }
    return `${base}Elige cuántos usuarios necesitas además de los incluidos en tu plan.`;
  });

  ngOnInit(): void {
    this.carrito.vaciar();
    this.cargar();
    this.cargarCatalogo();
    // Tiempo real: cambios de precios, planes o de tu suscripción se ven sin recargar
    this.rt.cambios('catalogo', 'acceso').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.cargar();
      this.cargarCatalogo();
    });
  }

  private cargarCatalogo(): void {
    this.publico.catalogo().subscribe({
      next: (c) => this.cat.set(c),
      error: () => this.error.set('No pudimos cargar los planes disponibles.'),
    });
  }

  private cargar(): void {
    this.api.cuenta().subscribe({
      next: (d) => {
        this.carrito.tipo.set(d.empresa.tipo);
        this.datos.set(d);
      },
      error: (e: HttpErrorResponse) => this.error.set(this.msg(e)),
    });
  }

  // ---------- Formato ----------
  soles(n: number): string {
    return 'S/ ' + n.toLocaleString('es-PE', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }
  fecha(iso: string): string {
    return new Date(iso).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  fechaHora(iso: string): string {
    return new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  nombreModulo(m: string): string { return NOMBRE_MODULO[m] ?? m; }
  estadoPedido(e: string): string { return ESTADO_PEDIDO[e] ?? e; }
  /** Color de la etiqueta de un servicio solicitado (solo interfaz). */
  tonoPedido(e: string): 'info' | 'warn' | 'ok' | 'bad' {
    return ({ nuevo: 'info', en_curso: 'warn', entregado: 'ok', cancelado: 'bad' } as const)[e as 'nuevo' | 'en_curso' | 'entregado' | 'cancelado'] ?? 'info';
  }
  diasRestantes(iso: string): number { return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000)); }
  diasTxt(iso: string): string {
    const d = this.diasRestantes(iso);
    return d === 0 ? 'vence hoy' : `quedan ${d} ${d === 1 ? 'día' : 'días'}`;
  }

  // ---------- Estado de cada suscripción ----------
  tono(s: SuscripcionCuenta): 'ok' | 'warn' | 'bad' {
    if (!s.vigente) return 'bad';
    return this.diasRestantes(s.vence_en) <= (s.periodo === 'anual' ? 30 : 7) ? 'warn' : 'ok';
  }
  textoEstado(s: SuscripcionCuenta): string {
    const t = this.tono(s);
    if (t === 'bad') return s.estado === 'cancelada' ? 'Cancelada' : 'Vencida';
    return t === 'warn' ? 'Por vencer' : 'Vigente';
  }
  progreso(s: SuscripcionCuenta): number {
    if (!s.vigente) return 0;
    return Math.min(100, Math.round((this.diasRestantes(s.vence_en) / (s.periodo === 'anual' ? 365 : 30)) * 100));
  }

  // ---------- Precios ----------
  private precio(p: PlanPub, concepto: string): number | null {
    const x = p.precios.find((y) => y.tipo_cuenta === this.carrito.tipo() && y.concepto === concepto && y.periodo === this.carrito.periodo());
    return x ? x.monto : null;
  }

  modos(p: PlanPub): Modo[] {
    const out: Modo[] = [];
    const defs: [ModoPlan, string][] = [['ver', 'Solo visualizar'], ['cotizar', 'Visualizar y cotizar']];
    for (const [modo, label] of defs) {
      const m = this.precio(p, modo);
      if (m !== null) out.push({ modo, label, monto: m });
    }
    return out;
  }

  private planDe(s: SuscripcionCuenta): PlanPub | undefined { return this.cat()?.planes.find((p) => p.id === s.plan_id); }

  precioSub(s: SuscripcionCuenta, modo: ModoPlan): number {
    const p = this.planDe(s);
    return p ? (this.precio(p, modo) ?? 0) : 0;
  }

  puedeRenovar(s: SuscripcionCuenta): boolean {
    const p = this.planDe(s);
    return !!p && this.precio(p, s.modo) !== null;
  }

  puedeMejorar(s: SuscripcionCuenta): boolean {
    const p = this.planDe(s);
    return !!p && s.modo === 'ver' && this.precio(p, 'cotizar') !== null;
  }

  precioExtraUnit(): number {
    const c = this.cat();
    if (!c) return 0;
    const ids = new Set<number>([...this.planesActivos().map((p) => p.id), ...this.carrito.planes().map((i) => i.plan_id)]);
    return Math.max(0, ...c.planes.filter((p) => ids.has(p.id)).map((p) => this.precio(p, 'usuario_extra') ?? 0));
  }

  // ---------- Acciones sobre el pedido ----------
  enRenovar(s: SuscripcionCuenta): boolean { return this.carrito.enCarrito(s.plan_id, s.modo); }
  enMejora(s: SuscripcionCuenta): boolean { return this.carrito.enCarrito(s.plan_id, 'cotizar'); }
  renovar(s: SuscripcionCuenta): void { this.carrito.alternarPlan(s.plan_id, s.modo); }
  mejorar(s: SuscripcionCuenta): void { this.carrito.alternarPlan(s.plan_id, 'cotizar'); }

  cambiarExtras(delta: number): void { this.carrito.extras.set(Math.max(0, Math.min(200, this.carrito.extras() + delta))); }
  setExtras(v: string): void {
    const n = Math.floor(Number(v));
    this.carrito.extras.set(Number.isFinite(n) && n > 0 ? Math.min(n, 200) : 0);
  }

  // ---------- Pago ----------
  revisar(): void {
    if (this.procesando() || !this.resumen().ok) return;
    this.procesando.set(true);
    this.error.set('');
    this.aviso.set('');
    this.api.crearOrden({
      periodo: this.carrito.periodo(), planes: this.carrito.planes(), servicios: this.carrito.servicios(),
      usuarios_extra: this.esEmpresa() ? this.carrito.extras() : 0,
    }).subscribe({
      next: (o) => { this.procesando.set(false); this.modalError.set(''); this.orden.set(o); },
      error: (e: HttpErrorResponse) => { this.procesando.set(false); this.error.set(this.msg(e)); },
    });
  }

  cancelarPago(): void { this.orden.set(null); this.modalError.set(''); }

  pagarDemo(rechazar: boolean): void { this.pagar(rechazar ? { simular: 'rechazado' } : {}); }

  async pagarCulqi(): Promise<void> {
    const o = this.orden();
    if (!o || this.procesando()) return;
    this.modalError.set('');
    try {
      const r = await pagarConCulqi(
        { total: o.total, moneda: o.moneda, llave: o.pago.llave_publica ?? '' },
        (d) => firstValueFrom(this.api.pagar(o.orden_id, d)),
        (v) => this.procesando.set(v),
      );
      this.orden.set(null);
      this.carrito.vaciar();
      this.aviso.set(r.mensaje);
      this.cargar();
      this.auth.refrescar().subscribe({ error: () => undefined }); // el menú se actualiza con los permisos nuevos
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      this.modalError.set(e instanceof HttpErrorResponse ? this.msg(e) : (e instanceof Error ? e.message : 'No se pudo procesar la tarjeta'));
    }
  }
  private pagar(datos: { token?: string; simular?: string }): void {
    const o = this.orden();
    if (!o || this.procesando()) return;
    this.procesando.set(true);
    this.modalError.set('');
    this.api.pagar(o.orden_id, datos).subscribe({
      next: (r) => {
        this.procesando.set(false);
        this.orden.set(null);
        this.carrito.vaciar();
        this.aviso.set(r.mensaje);
        this.cargar();
        this.auth.refrescar().subscribe({ error: () => undefined }); // el menú se actualiza con los permisos nuevos
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      error: (e: HttpErrorResponse) => { this.procesando.set(false); this.modalError.set(this.msg(e)); },
    });
  }

  private msg(e: HttpErrorResponse): string {
    const d = e.error?.detail;
    if (typeof d === 'string') return d;
    if (Array.isArray(d)) return 'Revisa los datos del pedido.';
    return 'No se pudo conectar con el servidor';
  }
}