import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { API, Contrato } from '../../../core/api';
import { AuthService } from '../../../core/auth.service';
import { IconComponent } from '../../../shared/icon.component';

interface ItemCot {
  idContratoItem: number; nomCubso: string; nomUnidadMedida: string; nomMoneda: string;
  cantidad: number; idCotizacionItem: number | null; precioUnitario: number | null;
}
interface RtmCot {
  idContratoRtmValor: number; nomRtm: string; valorConRtm: string | null; valorCotRtm: string | null;
}
interface ArchCot {
  idContratoArchivo: number; nomTipoArchivo: string; nombreArchivo: string; tamanio: string;
  idCotizacionArchivo: number | null; nombreArchivoCot: string | null;
}
interface CotCompleta {
  idCotizacion: number; fecVigencia: string | null; nomCorreo: string | null; numCelular: string | null;
  nomEstadoCotiza?: string;
}
interface Detalle {
  idTipoCotizacion: number;
  uitCotizacionCompletaProjection: CotCompleta | null;
  uitContratoItemCotizacionProjectionList: ItemCot[];
  uitContratoRtmCotizacionProjectionList: RtmCot[];
  contratoArchivoCotizacionProjectionList: ArchCot[];
}
interface Respuesta {
  detalle_cotizacion: Detalle; datos_contrato: any;
  local?: { fec_vigencia?: string; correo?: string; celular?: string };
}
type Tono = 'info' | 'success' | 'warning' | 'error';

@Component({
  selector: 'app-cotizar-modal',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'alEscape()' },
  template: `
    <div class="bg" (click)="alEscape()">
      <div class="modal" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">

        @if (guardando()) {
          <div class="saving" role="status" aria-live="polite">
            <span class="spin lg"></span>
            <b>Guardando borrador en SEACE…</b>
            <small>No cierres esta ventana</small>
          </div>
        }

        @if (confirmar(); as c) {
          <div class="conf-bg" (click)="confirmar.set(null)">
            <div class="conf" role="alertdialog" aria-modal="true" (click)="$event.stopPropagation()">
              <span class="conf-ico" [class.env]="c === 'enviar'">
                @if (c === 'guardar') {
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/></svg>
                } @else {
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z"/></svg>
                }
              </span>
              <h3>{{ c === 'guardar' ? '¿Guardar borrador en SEACE?' : '¿Enviar la cotización a la entidad?' }}</h3>
              <p>{{ c === 'guardar'
                    ? 'Se registrará un borrador a nombre de tu RUC. Podrás revisarlo antes de enviarlo.'
                    : 'Una vez enviada, la cotización llega a la entidad y no podrás modificarla.' }}</p>
              <dl class="c-res">
                <div><dt>Ítems</dt><dd>{{ nSeleccionados() }}</dd></div>
                <div><dt>Total</dt><dd>{{ moneda() }} {{ fmt(precioTotal()) }}</dd></div>
                <div><dt>Vigencia</dt><dd>{{ fecVigencia() }}</dd></div>
                <div><dt>Contacto</dt><dd>{{ correo() }}</dd></div>
              </dl>
              <div class="conf-acts">
                <button type="button" class="btn outline" (click)="confirmar.set(null)">Cancelar</button>
                <button type="button" class="btn solid" (click)="confirmado()">
                  {{ c === 'guardar' ? 'Sí, guardar borrador' : 'Sí, enviar cotización' }}
                </button>
              </div>
            </div>
          </div>
        }

        <!-- CABECERA -->
        <header class="head">
          <div class="h-txt">
            <div class="h-top">
              <span class="badge">{{ datos()?.nroDescripcion ?? contrato().codigo }}</span>
              @if (datos()?.fecFinCotizacion; as fin) {
                <span class="vence"><app-icon name="clock" [size]="12" /> Vence: {{ fin }}</span>
              }
            </div>
            <h2 id="cz-titulo">{{ datos()?.desObjetoContrato ?? contrato().descripcion }}</h2>
            <p class="ent"><app-icon name="building" [size]="14" /> <span>{{ datos()?.nomEntidad ?? contrato().entidad }}</span></p>
          </div>
          <button type="button" class="x" (click)="cerrar.emit()" aria-label="Cerrar (Esc)"><app-icon name="x" [size]="18" /></button>
        </header>

        <div class="body">
          @if (toast(); as t) {
            <div class="toast {{ t.tono }}" role="status">
              <span>{{ t.texto }}</span>
              <button type="button" (click)="toast.set(null)" aria-label="Cerrar aviso">✕</button>
            </div>
          }

          @if (cargando()) {
            <div class="estado" role="status" aria-live="polite">
              <span class="spin lg"></span>
              <b>Cargando ficha de cotización</b>
              <small>Sincronizando datos con SEACE…</small>
            </div>
          } @else if (error()) {
            <div class="estado">
              <span class="e-ico"><app-icon name="alert" [size]="22" /></span>
              <b>No se pudo cargar la cotización</b>
              <small>{{ error() }}</small>
              <button type="button" class="btn solid" (click)="cargar()">Reintentar</button>
            </div>
          } @else if (data()) {

            <!-- DOCUMENTOS -->
            @if (archivos().length) {
              <section>
                <h3 class="sec">Documentos solicitados</h3>
                <div class="docs">
                  @for (a of archivos(); track a.idContratoArchivo) {
                    <div class="doc" [class.listo]="a.idCotizacionArchivo && a.nombreArchivoCot">
                      <span class="doc-ico"><app-icon name="file" [size]="15" /></span>
                      <div class="doc-info">
                        <b class="doc-t" [attr.title]="a.nomTipoArchivo">{{ a.nomTipoArchivo }}</b>
                        <a class="doc-dl" [href]="urlFormato(a)" target="_blank" rel="noopener">
                          <app-icon name="download" [size]="11" /> Formato · {{ kb(a.tamanio) }} KB
                        </a>
                      </div>

                      @if (a.idCotizacionArchivo && a.nombreArchivoCot) {
                        <div class="up ok" [attr.title]="'Abrir ' + a.nombreArchivoCot">
                          <button type="button" class="nm" (click)="abrirArchivo(a)">{{ a.nombreArchivoCot }}</button>
                          <button type="button" class="mini-x" (click)="eliminarArchivo(a.idCotizacionArchivo!)"aria-label="Eliminar">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>
                          </button>
                        </div>
                      } @else if (pendientes()[a.idContratoArchivo]; as f) {
                        <div class="up pend" [attr.title]="f.name">
                          <span>{{ f.name }}</span>
                          <button type="button" class="mini-x" (click)="quitarPendiente(a.idContratoArchivo)" aria-label="Quitar">
                            <app-icon name="x" [size]="12" />
                          </button>
                        </div>
                      } @else {
                        <label class="drop" title="Máx. 50 MB">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>
                          Subir
                          <input type="file" hidden (change)="elegirArchivo(a.idContratoArchivo, $event)" />
                        </label>
                      }
                    </div>
                  }
                </div>
              </section>
            }

            <!-- ÍTEMS -->
            <section>
              <div class="sec-row">
                <h3 class="sec">Registro de ítems</h3>
                <span class="aviso">{{ esPorPaquete() ? 'Debe cotizar por todo el grupo de ítems' : 'Seleccione los ítems a cotizar' }}</span>
              </div>
              <div class="items">
                @for (i of items(); track i.idContratoItem) {
                  <div class="item" [class.sel]="!!seleccionados()[i.idContratoItem]">
                    <label class="it-main">
                      <input type="checkbox" class="chk" [checked]="!!seleccionados()[i.idContratoItem]" [disabled]="esPorPaquete()"
                             (change)="toggleItem(i.idContratoItem, $any($event.target).checked)" />
                      <span class="it-txt">
                        <b>{{ i.nomCubso }}</b>
                        <small>
                          <span class="tag">{{ i.cantidad }} {{ i.nomUnidadMedida }}</span>
                          <span class="tag">{{ i.nomMoneda }}</span>
                        </small>
                      </span>
                    </label>
                    <div class="it-precio">
                      <span class="lbl">P. unitario</span>
                      <input class="num" type="number" step="0.01" min="0" placeholder="0.00"
                             [attr.aria-label]="'Precio unitario de ' + i.nomCubso"
                             [value]="precios()[i.idContratoItem] ?? ''"
                             (input)="setPrecio(i.idContratoItem, $any($event.target).value)" />
                    </div>
                    <div class="it-total">
                      <span class="lbl">P. total</span>
                      <b class="chip">{{ fmt(pu(i.idContratoItem) * i.cantidad) }}</b>
                    </div>
                  </div>
                }
              </div>
            </section>

            <!-- RTM -->
            @if (rtm().length) {
              <section>
                <h3 class="sec">Requerimientos técnicos mínimos</h3>
                <div class="rtms">
                  @for (r of rtm(); track r.idContratoRtmValor; let n = $index) {
                    <div class="rtm">
                      <div class="r-desc">
                        <span class="r-n">{{ n + 1 }}</span>
                        <b>{{ r.nomRtm }}</b>
                      </div>
                      <div class="r-sol">
                        <span class="lbl">Solicitado</span>
                        <span class="r-val">{{ r.valorConRtm || '—' }}</span>
                      </div>
                      <div class="r-ofe">
                        <span class="lbl">Ofertado</span>
                        @if (r.nomRtm === 'Precio') {
                          <span class="ro">{{ fmt(precioTotal()) }}</span>
                        } @else {
                          <input class="txt" type="text" [attr.aria-label]="'Valor ofertado: ' + r.nomRtm"
                                 [value]="rtmValores()[r.idContratoRtmValor] ?? ''"
                                 (input)="setRtm(r.idContratoRtmValor, $any($event.target).value)" />
                        }
                      </div>
                    </div>
                  }
                </div>
              </section>
            }

            <!-- INFO ADICIONAL -->
            <section>
              <h3 class="sec">Información adicional</h3>
              <div class="grid3">
                <div class="field">
                  <label for="cz-vig">Vigencia de cotización</label>
                  <input id="cz-vig" type="date" [value]="fecVigencia()" (input)="fecVigencia.set($any($event.target).value)" />
                </div>
                <div class="field">
                  <label for="cz-mail">Correo de contacto</label>
                  <input id="cz-mail" type="email" placeholder="correo@empresa.com" [value]="correo()" (input)="correo.set($any($event.target).value)" />
                </div>
                <div class="field">
                  <label for="cz-cel">Celular de contacto</label>
                  <input id="cz-cel" type="text" inputmode="tel" placeholder="999 999 999" [value]="celular()" (input)="celular.set($any($event.target).value)" />
                </div>
              </div>
            </section>
          }
        </div>

        <!-- PIE -->
        @if (data() && !cargando()) {
          <footer class="foot">
            <div class="resumen">
              <div class="r-line"><span>Ítems seleccionados</span><b>{{ nSeleccionados() }} de {{ items().length }}</b></div>
              <div class="r-total"><span>Total cotizado</span><b>{{ moneda() }} {{ fmt(precioTotal()) }}</b></div>
            </div>
            <div class="acts">
              <button type="button" class="btn link" (click)="cerrar.emit()">Cancelar</button>
              <button type="button" class="btn outline" [disabled]="!puedeGuardar()" (click)="pedir('guardar')"
                      [attr.title]="tituloGuardar()">
                {{ idCotizacion() ? 'Actualizar borrador N° ' + idCotizacion() : 'Guardar borrador' }}
              </button>
              <button type="button" class="btn solid" [disabled]="!puedeEnviar()" (click)="pedir('enviar')"
                      [attr.title]="!idCotizacion() ? 'Primero guarda el borrador' : !todosSubidos() ? 'Sube todos los documentos solicitados' : ''">
                Enviar cotización
              </button>
            </div>
          </footer>
        }
      </div>
    </div>`,
  styles: [`
    :host {
      --p: #079a5b; --p-h: #068650; --p-soft: #e4f7ee; --p-ring: rgb(6 184 106 / .22);
      --ink: #1b2438; --muted: #6b7589; --line: #dfe5ec; --bg-soft: #f3f6f9;
      --ok: #0a9a5a; --ok-soft: #e3f6ec; --warn: #b45f06; --warn-soft: #fff1d6; --err: #d1383a;
      font-family: 'DM Sans', 'Poppins', system-ui, -apple-system, 'Segoe UI', sans-serif; color: var(--ink);
    }
    *, *::before, *::after { box-sizing: border-box; }

    .bg { position: fixed; inset: 0; z-index: 110; background: rgb(29 30 32 / .55); backdrop-filter: blur(2px); display: grid; place-items: center; padding: 16px; }
    .modal { position: relative; background: #fff; border-radius: 24px; width: min(860px, 100%); max-height: 94vh; max-height: 94dvh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 24px 60px rgb(0 0 0 / .28); }

    /* Cabecera */
    .head { display: flex; gap: 14px; align-items: flex-start; padding: 18px 24px 4px; flex: none; }
    .h-txt { flex: 1; min-width: 0; }
    .h-top { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 6px; }
    .badge { font-size: .7rem; font-weight: 700; padding: 3px 10px; border-radius: 8px; background: var(--p-soft); color: var(--p); letter-spacing: .02em; }
    .vence { display: inline-flex; gap: 5px; align-items: center; padding: 3px 10px; border-radius: 8px; font-size: .7rem; font-weight: 700; background: var(--warn-soft); color: var(--warn); }
    .h-txt h2 { margin: 0 0 4px; font-size: 1.05rem; font-weight: 700; line-height: 1.35; overflow-wrap: anywhere; }
    .ent { margin: 0; font-size: .85rem; color: var(--muted); display: flex; gap: 6px; align-items: flex-start; }
    .ent span { min-width: 0; overflow-wrap: anywhere; }
    .x { width: 36px; height: 36px; border-radius: 50%; border: 0; cursor: pointer; display: grid; place-items: center; color: var(--muted); background: transparent; flex: none; transition: background .15s; }
    .x:hover { background: var(--bg-soft); color: var(--ink); }

    /* Cuerpo */
    .body { flex: 1; overflow-y: auto; overflow-x: hidden; padding: 12px 24px 14px; display: flex; flex-direction: column; gap: 14px; min-height: 0; }
    .sec { margin: 0 0 8px; font-size: .9rem; font-weight: 700; color: var(--ink); }
    .sec-row { display: flex; justify-content: space-between; align-items: center; gap: 8px 12px; flex-wrap: wrap; margin-bottom: 8px; }
    .sec-row .sec { margin: 0; }
    .aviso { font-size: .72rem; font-weight: 700; color: var(--p); background: var(--p-soft); border-radius: 999px; padding: 4px 12px; }
    .lbl { font-size: .68rem; font-weight: 500; color: var(--muted); }

    /* Toast */
    .toast { display: flex; align-items: center; gap: 10px; padding: 11px 14px; border-radius: 12px; font-size: .82rem; font-weight: 600; border: 1px solid; }
    .toast span { flex: 1; }
    .toast button { border: 0; background: transparent; cursor: pointer; opacity: .6; color: inherit; }
    .toast.info { background: var(--p-soft); color: var(--p-h); border-color: #bfe9d3; }
    .toast.success { background: var(--ok-soft); color: var(--ok); border-color: #b7e6d6; }
    .toast.warning { background: var(--warn-soft); color: var(--warn); border-color: #fde0a8; }
    .toast.error { background: #fdebf1; color: var(--err); border-color: #f7c5d6; }

    /* Estados */
    .estado { display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; padding: 48px 16px; }
    .estado b { font-size: 1rem; }
    .estado small { color: var(--muted); font-size: .85rem; }
    .e-ico { width: 48px; height: 48px; border-radius: 50%; display: grid; place-items: center; background: #fdebf1; color: var(--err); }

    /* Documentos (compacto: una fila por documento) */
    .docs { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 8px; }
    .doc { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 10px; align-items: center; border: 1px solid var(--line); border-radius: 12px; padding: 7px 10px; transition: border-color .15s; }
    .doc.listo { border-color: var(--ok); }
    .doc-ico { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; background: var(--p-soft); color: var(--p); flex: none; }
    .doc.listo .doc-ico { background: var(--ok-soft); color: var(--ok); }
    .doc-info { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .doc-t { font-size: .78rem; font-weight: 600; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .doc-dl { display: inline-flex; align-items: center; gap: 4px; font-size: .68rem; font-weight: 600; color: var(--p); text-decoration: none; width: fit-content; }
    .doc-dl:hover { color: var(--p-h); text-decoration: underline; }
    .drop { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 32px; padding: 0 14px; border: 1.5px dashed #8fd9b6; border-radius: 9px; font-size: .74rem; font-weight: 700; color: var(--p); cursor: pointer; transition: background .15s, border-color .15s; white-space: nowrap; }
    .drop:hover, .drop:focus-within { border-color: var(--p); background: var(--p-soft); }
    .up { display: flex; align-items: center; gap: 6px; height: 32px; max-width: 150px; padding: 0 4px 0 10px; border-radius: 9px; font-size: .7rem; font-weight: 600; }
    .up span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .up .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; background: none; border: 0; padding: 0; font: inherit; color: inherit; cursor: pointer; text-decoration: underline; }
    .up.ok { background: var(--ok-soft); color: var(--ok); }
    .up.pend { background: var(--p-soft); color: var(--p-h); }
    .mini-x { width: 24px; height: 24px; border: 0; border-radius: 7px; cursor: pointer; display: grid; place-items: center; background: #fff; color: var(--err); flex: none; }
    .mini-x:hover { background: #fdebf1; }

    /* Ítems como tarjetas seleccionables */
    .items { display: flex; flex-direction: column; gap: 8px; }
    .item { display: grid; grid-template-columns: minmax(0, 1fr) 130px 130px; gap: 12px; align-items: center; padding: 9px 14px; border: 1px solid var(--line); border-radius: 14px; background: #fff; transition: border-color .15s, background .15s, box-shadow .15s; }
    .item.sel { border-color: var(--p); box-shadow: 0 0 0 1px var(--p) inset; }
    .item:not(.sel) .it-precio, .item:not(.sel) .it-total { opacity: .5; }
    .it-main { display: flex; gap: 12px; align-items: flex-start; cursor: pointer; min-width: 0; }
    .it-txt { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .it-txt b { font-size: .88rem; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
    .it-txt small { display: flex; flex-wrap: wrap; gap: 6px; }
    .tag { font-size: .7rem; font-weight: 600; padding: 2px 9px; border-radius: 999px; background: var(--p-soft); color: var(--p-h); }
    .it-precio, .it-total { display: flex; flex-direction: column; gap: 4px; }
    .it-total { align-items: flex-end; }
    .chip { display: inline-block; padding: 7px 12px; border-radius: 10px; background: var(--bg-soft); font-size: .9rem; font-weight: 700; white-space: nowrap; }

    /* Radio-like checkbox */
    .chk { appearance: none; -webkit-appearance: none; width: 22px; height: 22px; margin: 1px 0 0; border: 2px solid #8b8fa0; border-radius: 50%; background: #fff; cursor: pointer; flex: none; transition: border-color .15s, background .15s; }
    .chk:checked { border-color: var(--p); background: radial-gradient(circle, var(--p) 0 42%, #fff 46%); }
    .chk:focus-visible { outline: 3px solid var(--p-ring); outline-offset: 2px; }
    .chk:disabled { cursor: not-allowed; opacity: .75; }

    /* RTM */
    .rtms { display: flex; flex-direction: column; gap: 6px; }
    .rtm { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, 1fr); gap: 12px; align-items: center; padding: 8px 14px; border: 1px solid var(--line); border-radius: 12px; }
    .r-desc { display: flex; gap: 10px; align-items: center; min-width: 0; }
    .r-desc b { font-size: .85rem; font-weight: 600; overflow-wrap: anywhere; }
    .r-n { width: 24px; height: 24px; border-radius: 50%; background: var(--bg-soft); color: var(--muted); font-size: .72rem; font-weight: 700; display: grid; place-items: center; flex: none; }
    .r-sol, .r-ofe { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .r-val { font-size: .85rem; color: var(--muted); overflow-wrap: anywhere; }
    .ro { display: inline-block; padding: 9px 12px; border-radius: 10px; background: var(--bg-soft); font-weight: 700; font-size: .88rem; }

    /* Inputs */
    input.num, input.txt, .field input { font: inherit; font-size: .88rem; color: var(--ink); border: 1px solid var(--line); border-radius: 10px; padding: 9px 12px; outline: none; background: #fff; transition: border-color .15s, box-shadow .15s; }
    input.num { width: 100%; text-align: right; font-weight: 600; }
    input.txt { width: 100%; }
    input::placeholder { color: #a3a6b4; }
    input:hover:not(:disabled) { border-color: #a9acba; }
    input.num:focus, input.txt:focus, .field input:focus { border-color: var(--p); box-shadow: 0 0 0 3px var(--p-ring); }

    .grid3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; }
    .field { display: flex; flex-direction: column; gap: 6px; }
    .field label { font-size: .75rem; font-weight: 600; color: var(--muted); }
    .field input { width: 100%; padding: 9px 14px; border-radius: 12px; }

    /* Pie */
    .foot { display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 16px; padding: 12px 24px 14px; border-top: 1px solid #eceef2; flex: none; background: #fff; }
    .resumen { background: var(--bg-soft); border-radius: 14px; padding: 8px 16px; display: flex; flex-direction: column; gap: 2px; flex: 1 1 240px; min-width: 0; }
    .r-line { display: flex; justify-content: space-between; gap: 10px; font-size: .82rem; color: var(--muted); }
    .r-line b { color: var(--ink); font-weight: 600; }
    .r-total { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
    .r-total span { font-size: .95rem; font-weight: 700; }
    .r-total b { font-size: 1.35rem; font-weight: 700; letter-spacing: -.01em; }
    .acts { display: flex; gap: 8px; justify-content: flex-end; align-items: center; flex-wrap: wrap; }
    .btn { display: inline-flex; align-items: center; justify-content: center; height: 42px; padding: 0 20px; font: inherit; font-size: .88rem; font-weight: 700; border-radius: 12px; border: 1.5px solid transparent; cursor: pointer; transition: background .15s, opacity .15s, border-color .15s; white-space: nowrap; }
    .btn:focus-visible { outline: 3px solid var(--p-ring); outline-offset: 2px; }
    .btn:disabled { opacity: .45; cursor: not-allowed; }
    .btn.solid { background: var(--p); color: #fff; }
    .btn.solid:hover:not(:disabled) { background: var(--p-h); }
    .btn.outline { background: #fff; color: var(--p); border-color: var(--p); }
    .btn.outline:hover:not(:disabled) { background: var(--p-soft); }
    .btn.link { background: transparent; color: var(--p); padding: 0 14px; }
    .btn.link:hover { background: var(--p-soft); }

    .spin { width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--p-soft); border-top-color: var(--p); animation: giro .7s linear infinite; }
    .spin.lg { width: 44px; height: 44px; border-width: 4px; }
    .toast { position: sticky; top: 0; z-index: 3; box-shadow: 0 6px 16px rgb(0 0 0 / .08); }
    .saving { position: absolute; inset: 0; z-index: 6; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; background: rgb(255 255 255 / .88); backdrop-filter: blur(2px); }
    .saving small { color: var(--muted); font-size: .8rem; }
    .conf-bg { position: absolute; inset: 0; z-index: 7; display: grid; place-items: center; padding: 16px; background: rgb(29 30 32 / .55); }
    .conf { width: min(440px, 100%); background: #fff; border-radius: 20px; padding: 24px; text-align: center; box-shadow: 0 20px 50px rgb(0 0 0 / .3); animation: sube .18s ease-out; }
    .conf-ico { width: 52px; height: 52px; margin: 0 auto 12px; border-radius: 50%; display: grid; place-items: center; background: var(--p-soft); color: var(--p); }
    .conf-ico.env { background: var(--ok-soft); color: var(--ok); }
    .conf h3 { margin: 0 0 6px; font-size: 1.05rem; }
    .conf p { margin: 0 0 14px; font-size: .84rem; color: var(--muted); line-height: 1.5; }
    .c-res { margin: 0 0 18px; padding: 12px 14px; border-radius: 14px; background: var(--bg-soft); display: grid; gap: 6px; text-align: left; }
    .c-res div { display: flex; justify-content: space-between; gap: 12px; font-size: .82rem; }
    .c-res dt { color: var(--muted); }
    .c-res dd { margin: 0; font-weight: 700; text-align: right; overflow-wrap: anywhere; }
    .conf-acts { display: flex; gap: 8px; }
    .conf-acts .btn { flex: 1; }
    @keyframes sube { from { transform: translateY(8px); opacity: 0; } }
    @keyframes giro { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spin { animation-duration: 2s; } * { transition: none !important; } }

    /* Tablet */
    @media (max-width: 760px) {
      .item { grid-template-columns: 1fr 1fr; gap: 12px; }
      .it-main { grid-column: 1 / -1; }
      .it-total { align-items: stretch; }
      .chip { text-align: right; }
      .rtm { grid-template-columns: 1fr 1fr; }
      .r-desc { grid-column: 1 / -1; }
    }

    /* Móvil: modal tipo bottom-sheet */
    @media (max-width: 600px) {
      .bg { padding: 0; place-items: end center; }
      .modal { width: 100%; max-height: 96vh; max-height: 96dvh; border-radius: 22px 22px 0 0; }
      .head { padding: 14px 14px 2px; }
      .h-txt h2 { font-size: 1rem; }
      .body { padding: 10px 14px 12px; gap: 12px; }
      .foot { padding: 10px 14px calc(12px + env(safe-area-inset-bottom)); gap: 10px; flex-direction: column; align-items: stretch; }
      .resumen { padding: 8px 12px; flex: none; }
      .r-total b { font-size: 1.2rem; }
      .acts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .acts .btn { width: 100%; padding: 0 10px; }
      .acts .btn.solid { grid-column: 1 / -1; order: 1; }
      .acts .btn.outline { order: 2; }
      .acts .btn.link { order: 3; }
      .docs { grid-template-columns: 1fr; }
      .doc { padding: 6px 8px; gap: 8px; }
      .rtm { grid-template-columns: 1fr; gap: 8px; }
    }
    @media (max-width: 380px) {
      .item { grid-template-columns: 1fr; }
      .acts { grid-template-columns: 1fr; }
      .acts .btn.solid, .acts .btn.outline, .acts .btn.link { grid-column: auto; order: initial; }
    }
  `],
})
export class CotizarModalComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  readonly contrato = input.required<Contrato>();
  readonly cerrar = output<void>();

  readonly data = signal<Respuesta | null>(null);
  readonly cargando = signal(true);
  readonly error = signal('');
  readonly toast = signal<{ texto: string; tono: Tono } | null>(null);

  readonly idCotizacion = signal<number | null>(null);
  readonly seleccionados = signal<Record<number, boolean>>({});
  readonly precios = signal<Partial<Record<number, string>>>({});
  readonly rtmValores = signal<Partial<Record<number, string>>>({});
  readonly pendientes = signal<Record<number, File>>({});
  readonly fecVigencia = signal('');
  readonly correo = signal('');
  readonly celular = signal('');
  readonly confirmar = signal<'guardar' | 'enviar' | null>(null);
  readonly guardando = signal(false);
  readonly enviada = signal(false);

  readonly datos = computed(() => this.data()?.datos_contrato ?? null);
  private readonly det = computed(() => this.data()?.detalle_cotizacion ?? null);
  readonly items = computed<ItemCot[]>(() => this.det()?.uitContratoItemCotizacionProjectionList ?? []);
  readonly rtm = computed<RtmCot[]>(() => this.det()?.uitContratoRtmCotizacionProjectionList ?? []);
  readonly archivos = computed<ArchCot[]>(() => this.det()?.contratoArchivoCotizacionProjectionList ?? []);
  readonly esPorPaquete = computed(() => this.det()?.idTipoCotizacion === 1);
  readonly moneda = computed(() => (this.items()[0]?.nomMoneda ?? '').toUpperCase().startsWith('D') ? 'US$' : 'S/');

  readonly nSeleccionados = computed(() =>
    this.items().filter(i => this.seleccionados()[i.idContratoItem]).length);
  readonly precioTotal = computed(() =>
    this.items().reduce((s, i) => this.seleccionados()[i.idContratoItem] ? s + this.pu(i.idContratoItem) * i.cantidad : s, 0));
  readonly hayItemSinPrecio = computed(() =>
    this.items().some(i => this.seleccionados()[i.idContratoItem] && this.pu(i.idContratoItem) <= 0));
  readonly todosSubidos = computed(() =>
    this.archivos().every(a => !!(a.idCotizacionArchivo && a.nombreArchivoCot)));
  readonly puedeGuardar = computed(() =>
    this.esPorPaquete() && !this.guardando() && !this.enviada() &&
    this.nSeleccionados() > 0 && !!this.fecVigencia() && !!this.correo().trim() && !this.hayItemSinPrecio());
  readonly tituloGuardar = computed(() =>
    this.idCotizacion() ? 'Actualiza el borrador existente en SEACE.'
    : !this.esPorPaquete() ? 'El guardado de cotizaciones por ítem aún no está conectado.'
    : this.hayItemSinPrecio() ? 'Todos los ítems seleccionados necesitan precio' : '');
  readonly puedeEnviar = computed(() => !!this.idCotizacion() && this.todosSubidos() && !this.enviada() && !this.guardando());

  ngOnInit(): void { this.cargar(); }

  cargar(): void {
    this.cargando.set(true);
    this.error.set('');
    this.http.get<Respuesta>(`${API}/cotizar/detalle/${this.contrato().id_contrato}`).subscribe({
      next: (d) => { this.iniciar(d); this.data.set(d); this.cargando.set(false); },
      error: (e) => {
        this.error.set(e?.error?.detail ?? 'No se pudo cargar la cotización');
        this.cargando.set(false);
      },
    });
  }

  private iniciar(d: Respuesta): void {
    const det = d.detalle_cotizacion;
    const cot = det.uitCotizacionCompletaProjection;
    this.idCotizacion.set(cot?.idCotizacion ?? null);
    this.enviada.set(!!cot?.idCotizacion && !!cot.nomEstadoCotiza && cot.nomEstadoCotiza.toUpperCase() !== 'BORRADOR');

    const loc = d.local ?? {};
    if (cot?.fecVigencia) {
      this.fecVigencia.set(cot.fecVigencia.split(' ')[0].split('/').reverse().join('-'));
    } else if (loc.fec_vigencia) {
      this.fecVigencia.set(loc.fec_vigencia);
    } else {
      const f = new Date();
      f.setMonth(f.getMonth() + 1);
      this.fecVigencia.set(f.toISOString().split('T')[0]);
    }
    this.correo.set(cot?.nomCorreo || loc.correo || '');
    this.celular.set(cot?.numCelular || loc.celular || '');

    const sel: Record<number, boolean> = {};
    const pre: Record<number, string> = {};
    for (const i of det.uitContratoItemCotizacionProjectionList ?? []) {
      sel[i.idContratoItem] = true;
      pre[i.idContratoItem] = i.precioUnitario != null ? String(i.precioUnitario) : '';
    }
    this.seleccionados.set(sel);
    this.precios.set(pre);

    const rtm: Record<number, string> = {};
    for (const r of det.uitContratoRtmCotizacionProjectionList ?? []) {
      if (r.nomRtm !== 'Precio') {
        const base = r.valorCotRtm || r.valorConRtm || '';
        rtm[r.idContratoRtmValor] = /plazo/i.test(r.nomRtm) ? (/\d+/.exec(base)?.[0] ?? base) : base;
      }
    }
    this.rtmValores.set(rtm);
    this.pendientes.set({});
  }

  // ---- Edición local ----
  pu(id: number): number { return parseFloat(this.precios()[id] || '0') || 0; }
  setPrecio(id: number, v: string): void { this.precios.update(p => ({ ...p, [id]: v })); }
  setRtm(id: number, v: string): void { this.rtmValores.update(p => ({ ...p, [id]: v })); }
  toggleItem(id: number, on: boolean): void { this.seleccionados.update(s => ({ ...s, [id]: on })); }

  elegirArchivo(idArchivo: number, ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    if (f.size > 50 * 1024 * 1024) { this.avisar('El archivo supera los 50 MB.', 'warning'); return; }
    this.pendientes.update(p => ({ ...p, [idArchivo]: f }));
    if (this.idCotizacion()) this.subirArchivo(idArchivo, f);
    else this.avisar('El archivo se subirá cuando guardes el borrador.', 'info');
  }
  quitarPendiente(idArchivo: number): void {
    this.pendientes.update(p => { const c = { ...p }; delete c[idArchivo]; return c; });
  }

  // ---- Archivos y envío (SEACE) ----
  private subirArchivo(idArchivo: number, f: File): void {
    const fd = new FormData();
    fd.append('archivo', f, f.name);
    this.http.post(`${API}/cotizar/archivo/${this.contrato().id_contrato}/${idArchivo}`, fd).subscribe({
      next: () => {
        this.quitarPendiente(idArchivo);
        this.refrescarArchivos();
        this.avisar(`Archivo subido a SEACE: ${f.name}`, 'success');
      },
      error: (e) => {
        const det = e?.error?.detail;
        this.avisar(typeof det === 'string' ? det : `No se pudo subir ${f.name}.`, 'error');
      },
    });
  }

  private subirPendientes(): void {
    for (const [id, f] of Object.entries(this.pendientes())) this.subirArchivo(Number(id), f);
  }

  abrirArchivo(a: ArchCot): void {
    if (!a.idCotizacionArchivo) return;
    this.http.get(`${API}/cotizar/archivo/${this.contrato().id_contrato}/${a.idCotizacionArchivo}`,
                  { responseType: 'blob' }).subscribe({
      next: (b) => {
        const url = URL.createObjectURL(b);
        if (b.type.startsWith('application/pdf') || b.type.startsWith('image/')) {
          window.open(url, '_blank');
        } else {
          const l = document.createElement('a');
          l.href = url;
          l.download = a.nombreArchivoCot ?? 'documento';
          l.click();
        }
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      },
      error: () => this.avisar('No se pudo abrir el documento.', 'error'),
    });
  }

  eliminarArchivo(idCotizacionArchivo: number): void {
    this.http.delete(`${API}/cotizar/archivo/${this.contrato().id_contrato}/${idCotizacionArchivo}`).subscribe({
      next: () => { this.refrescarArchivos(); this.avisar('Documento eliminado de SEACE.', 'success'); },
      error: (e) => {
        const det = e?.error?.detail;
        this.avisar(typeof det === 'string' ? det : 'No se pudo eliminar el documento.', 'error');
      },
    });
  }

  private enviarCotizacion(): void {
    if (!this.puedeEnviar()) return;
    this.guardando.set(true);
    this.http.post(`${API}/cotizar/enviar/${this.contrato().id_contrato}`, {}).subscribe({
      next: () => {
        this.guardando.set(false);
        this.enviada.set(true);
        this.refrescarArchivos();
        this.avisar('Cotización enviada a la entidad.', 'success');
      },
      error: (e) => {
        this.guardando.set(false);
        const det = e?.error?.detail;
        this.avisar(typeof det === 'string' ? det : 'No se pudo enviar la cotización.', 'error');
      },
    });
  }

  // Recarga solo los datos de SEACE (para ver archivos subidos) sin pisar lo que estás editando
  private refrescarArchivos(): void {
    this.http.get<Respuesta>(`${API}/cotizar/detalle/${this.contrato().id_contrato}`)
      .subscribe({ next: (d) => this.data.set(d) });
  }

  // ---- Helpers de presentación ----
  fmt(n: number): string { return n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  kb(t: string): string { return ((parseInt(t, 10) || 0) / 1024).toFixed(1); }
  urlFormato(a: ArchCot): string {
    const tk = encodeURIComponent(this.auth.token() ?? '');
    return `${API}/archivo/${a.idContratoArchivo}?nombre=${encodeURIComponent(a.nombreArchivo)}&token=${tk}`;
  }
  private avisar(texto: string, tono: Tono): void {
    this.toast.set({ texto, tono });
    setTimeout(() => this.toast.set(null), tono === 'error' ? 9000 : 4000);
  }

  // ---- Confirmación y acciones ----
  alEscape(): void {
    if (this.guardando()) return;
    if (this.confirmar()) { this.confirmar.set(null); return; }
    this.cerrar.emit();
  }

  pedir(accion: 'guardar' | 'enviar'): void {
    this.toast.set(null);
    this.confirmar.set(accion);
  }

  confirmado(): void {
    const accion = this.confirmar();
    this.confirmar.set(null);
    if (accion === 'guardar') this.guardarBorrador();
    else if (accion === 'enviar') this.enviarCotizacion();
  }

  private guardarBorrador(): void {
    if (!this.puedeGuardar()) return;
    this.guardando.set(true);
    const body = {
      idContrato: this.contrato().id_contrato,
      fecVigencia: this.fecVigencia(),
      nomCorreo: this.correo().trim(),
      numCelular: this.celular().trim(),
      items: this.items()
        .filter(i => this.seleccionados()[i.idContratoItem])
        .map(i => ({ idContratoItem: i.idContratoItem, precioUnitario: this.pu(i.idContratoItem) })),
      rtm: this.rtm()
        .filter(r => r.nomRtm !== 'Precio')
        .map(r => ({ idContratoRtmValor: r.idContratoRtmValor, valor: this.rtmValores()[r.idContratoRtmValor] ?? '' })),
    };
    this.http.post<{ idCotizacion: number }>(`${API}/cotizar/borrador`, body).subscribe({
      next: (r) => {
        this.idCotizacion.set(r.idCotizacion);
        this.guardando.set(false);
        this.avisar(`Borrador guardado en SEACE (N° ${r.idCotizacion}).`, 'success');
        this.subirPendientes();
      },
      error: (e) => {
        this.guardando.set(false);
        const det = e?.error?.detail;
        this.avisar(typeof det === 'string' ? det : 'No se pudo guardar el borrador. Revisa los datos.', 'error');
      },
    });
  }

  pronto(accion: string): void {
    this.avisar(`${accion}: aún no está conectado con SEACE (siguiente paso).`, 'info');
  }
}