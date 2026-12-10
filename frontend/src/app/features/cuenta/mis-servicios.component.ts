import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { TiempoRealService } from '../../core/tiempo-real.service';
import { IconComponent } from '../../shared/icon.component';
import { MiCalendarioComponent, SesionAgenda } from './mi-calendario.component';
import { MisServicios, MisServiciosService, ServicioCli, SesionCli, SlotCli } from './mis-servicios.service';

const ZONA = 'America/Lima';
interface Agenda { pid: number; sesionId: number | null; slots: SlotCli[]; cargando: boolean; dia: string | null; elegido: SlotCli | null; }

const ESTADO_SERVICIO: Record<string, string> = { nuevo: 'Recibido', en_curso: 'En curso', entregado: 'Completado', cancelado: 'Cancelado' };
const ESTADO_SESION: Record<string, string> = { programada: 'Programada', realizada: 'Realizada', no_asistio: 'No asististe', cancelada: 'Cancelada' };
const ESTADO_ENT: Record<string, string> = { pendiente: 'Pendiente', en_curso: 'En curso', hecho: 'Hecho' };
const PLATAFORMA: Record<string, string> = { meet: 'Google Meet', zoom: 'Zoom', otra: 'Videollamada' };

@Component({
  selector: 'app-mis-servicios',
  imports: [IconComponent, MiCalendarioComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!lista().length && datos() && mostrarVacio()) {
      <section class="vacio-s">
        <span class="vs-ico"><app-icon name="package" [size]="30" /></span>
        <h3>Aún no tienes servicios en este módulo</h3>
        <p>Cuando contrates un servicio personalizado verás aquí su avance, tus sesiones y tu calendario.</p>
        <a class="btn primary" routerLink="/cuenta">Contratar un servicio</a>
      </section>
    }

    @if (lista().length) {
      <section class="bloque">
        <div class="b-cab">
          <h2><span class="h-ico"><app-icon name="package" [size]="16" /></span> Mis servicios <span class="cnt">{{ lista().length }}</span></h2>
          <span class="viv" [class.on]="rt.conectado()" role="status"><i></i> {{ rt.conectado() ? 'En vivo' : 'Reconectando…' }}</span>
        </div>
        @if (mensaje()) { <p class="banner ok" role="status"><app-icon name="circle-check" [size]="18" /> {{ mensaje() }}</p> }
        @if (error()) { <p class="banner bad" role="alert"><app-icon name="alert" [size]="18" /> {{ error() }}</p> }

        @if (todasSesiones().length) { <app-mi-calendario [sesiones]="todasSesiones()" /> }

        <div class="srvs">
          @for (s of lista(); track s.id) {
            @let prox = proxima(s);
            <article class="srv">
              <div class="s-top">
                <span class="s-ico"><app-icon name="package" [size]="20" /></span>
                <div class="s-tit"><h3>{{ s.servicio_nombre }}</h3><small>Contratado el {{ fechaCorta(s.creado_en) }}</small></div>
                <span class="estado" [class.ok]="s.estado === 'entregado'" [class.azul]="s.estado === 'en_curso'" [class.bad]="s.estado === 'cancelado'">{{ estadoServicio(s.estado) }}</span>
              </div>

              <div class="avance">
                <div class="barra"><span [style.width.%]="s.progreso"></span></div>
                <small><b>{{ s.progreso }}%</b> completado
                  @if (s.sesiones_incluidas > 0) { · {{ realizadas(s) }} de {{ s.sesiones_incluidas }} sesiones realizadas }
                </small>
              </div>

              @if (prox) {
                <div class="prox">
                  <span class="p-ico"><app-icon name="calendar" [size]="20" /></span>
                  <div class="p-txt"><b>Tu próxima sesión</b><span>{{ fechaHora(prox.inicio) }} · con {{ prox.asesor }}</span></div>
                  @if (puedeUnirse(prox)) {
                    <a class="btn primary" [href]="prox.enlace" target="_blank" rel="noopener"><app-icon name="video" [size]="16" /> Unirme ahora</a>
                  }
                </div>
              }

              @if (s.pendientes_agendar > 0) {
                <div class="cta">
                  <p>Te {{ s.pendientes_agendar === 1 ? 'queda' : 'quedan' }} <b>{{ s.pendientes_agendar }}</b>
                    {{ s.pendientes_agendar === 1 ? 'sesión' : 'sesiones' }} por agendar ({{ s.duracion_min }} min cada una).</p>
                  <button type="button" class="btn primary" (click)="abrirAg(s.id, null)"><app-icon name="calendar" [size]="16" /> Agendar sesión</button>
                </div>
              }

              @if (visibles(s).length) {
                <h4>Sesiones</h4>
                <ul class="sess">
                  @for (x of visibles(s); track x.id) {
                    <li class="ses">
                      <div class="s-fecha" aria-hidden="true"><b>{{ diaNum(x.inicio) }}</b><small>{{ mesTxt(x.inicio) }}</small></div>
                      <div class="s-cuerpo">
                        <div class="x-top">
                          <b>{{ fechaHora(x.inicio) }}</b><small>a {{ hora(x.fin) }}</small>
                          <span class="estado" [class.ok]="x.estado === 'realizada'" [class.azul]="x.estado === 'programada'" [class.bad]="x.estado === 'no_asistio'">{{ estadoSesion(x.estado) }}</span>
                        </div>
                        <small>Con {{ x.asesor }} · {{ plataforma(x.plataforma) }}</small>
                        @if (x.estado === 'programada') {
                          <div class="x-acc">
                            @if (puedeUnirse(x)) {
                              <a class="btn primary" [href]="x.enlace" target="_blank" rel="noopener"><app-icon name="video" [size]="15" /> Unirme</a>
                            } @else if (x.enlace) {
                              <a class="btn" [href]="x.enlace" target="_blank" rel="noopener"><app-icon name="link" [size]="15" /> Ver enlace</a>
                            }
                            @if (x.puede_cambiar) {
                              <button type="button" class="btn" (click)="abrirAg(s.id, x.id)">Reprogramar</button>
                              <button type="button" class="btn peligro" (click)="cancelar(x)">Cancelar</button>
                            } @else {
                              <small class="limite">Cambios hasta {{ reglas().cancelacion_horas }} h antes de la sesión</small>
                            }
                          </div>
                        }
                      </div>
                    </li>
                  }
                </ul>
              }

              <h4>Qué incluye tu servicio</h4>
              <ul class="ents">
                @for (e of s.entregables; track e.id) {
                  <li [class.hecho]="e.estado === 'hecho'">
                    <span class="chk" [class.ok]="e.estado === 'hecho'" [class.cur]="e.estado === 'en_curso'">
                      @if (e.estado === 'hecho') { <app-icon name="check" [size]="13" /> }
                    </span>
                    <div><b>{{ e.titulo }}</b>@if (e.nota) { <small>{{ e.nota }}</small> }</div>
                    <span class="et" [class.ok]="e.estado === 'hecho'" [class.azul]="e.estado === 'en_curso'">{{ estadoEnt(e.estado) }}</span>
                  </li>
                } @empty { <li class="vacio-e">Tu asesor irá registrando aquí lo que se te entrega.</li> }
              </ul>
            </article>
          }
        </div>
      </section>
    }

    @if (ag(); as g) {
      <div class="overlay" (click)="cerrarAg()">
        <div class="modal" role="dialog" aria-modal="true" aria-label="Agendar sesión" (click)="$event.stopPropagation()">
          <header class="m-cab">
            <h3>{{ g.sesionId ? 'Reprogramar sesión' : 'Agendar sesión' }}</h3>
            <button type="button" class="x" aria-label="Cerrar" (click)="cerrarAg()"><app-icon name="x" [size]="18" /></button>
          </header>

          @if (g.cargando) {
            <p class="nota"><span class="spin"></span> Buscando horarios disponibles…</p>
          } @else if (!dias().length) {
            <p class="nota">Por ahora no hay horarios libres. Vuelve a intentarlo pronto o escríbenos.</p>
          } @else {
            @if (error()) { <p class="m-err" role="alert">{{ error() }}</p> }
            <p class="nota">Elige el día y la hora (hora de Lima).</p>
            <div class="dias">
              @for (d of dias(); track d.clave) {
                <button type="button" class="dia" [class.on]="g.dia === d.clave" (click)="elegirDia(d.clave)">
                  {{ d.etiqueta }}<small>{{ d.slots.length }} {{ d.slots.length === 1 ? 'horario' : 'horarios' }}</small>
                </button>
              }
            </div>
            @if (g.dia) {
              <div class="slots">
                @for (s of slotsDia(); track s.inicio) {
                  <button type="button" class="slot" [class.on]="g.elegido?.inicio === s.inicio" (click)="elegirSlot(s)">{{ hora(s.inicio) }}</button>
                }
              </div>
            }
          }

          @if (g.elegido; as e) {
            <div class="conf">
              <p><app-icon name="calendar" [size]="16" /> {{ fechaHora(e.inicio) }} a {{ hora(e.fin) }}</p>
              <button type="button" class="btn primary" [disabled]="guardando()" (click)="confirmar()">
                {{ guardando() ? 'Guardando…' : (g.sesionId ? 'Confirmar nuevo horario' : 'Confirmar sesión') }}
              </button>
            </div>
          }
        </div>
      </div>
    }
  `,
  styles: [`
    /* =====================================================
       Mis servicios — misma paleta que Contrataciones (verde de marca)
       Tema claro / oscuro: lee data-theme del <html> que pone el shell
       ===================================================== */
    :host {
      --ink: #1b2438; --muted: #6b7589; --line: #e1e7ee; --line-2: #cdd5df;
      --surface: #ffffff; --soft: #f5f7fa; --chip: #ebeff4;
      --pri: #079a5b; --pri-h: #068650; --on-pri: #ffffff;
      --acc: #06b86a; --acc-ink: #04804a; --acc-soft: #e4f7ee;
      --ok: #0a9a5a; --ok-bg: #e3f6ec;
      --info: #2563eb; --info-bg: #e6eefe;
      --warn: #b45f06; --warn-bg: #fff1d6;
      --danger: #d1383a; --danger-bg: #fde8e7;
      --ring: rgb(6 184 106 / .22);
      --veil: rgb(13 21 36 / .55);
      --radius: 22px;
      --shadow: 0 1px 2px rgb(27 36 56 / .05);
      --shadow-h: 0 16px 32px -18px rgb(27 36 56 / .35);

      display: block; color: var(--ink);
      font-family: 'DM Sans', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 14px; -webkit-font-smoothing: antialiased;
    }
    :host-context([data-theme='dark']) {
      --ink: #e8edf5; --muted: #95a2ba; --line: #2a3550; --line-2: #3a4870;
      --surface: #1b2438; --soft: #151e32; --chip: #243049;
      --pri: #06b86a; --pri-h: #05a35d; --on-pri: #ffffff;
      --acc: #06b86a; --acc-ink: #5fe3a8; --acc-soft: rgb(6 184 106 / .16);
      --ok: #4ade9a; --ok-bg: rgb(6 184 106 / .16);
      --info: #7aa7ff; --info-bg: rgb(37 99 235 / .2);
      --warn: #f5b04d; --warn-bg: rgb(245 165 36 / .16);
      --danger: #ff8c8e; --danger-bg: rgb(239 68 68 / .16);
      --ring: rgb(6 184 106 / .3);
      --veil: rgb(5 9 18 / .7);
      --shadow: 0 1px 2px rgb(0 0 0 / .3);
      --shadow-h: 0 18px 36px -16px rgb(0 0 0 / .75);
    }
    * { box-sizing: border-box; }
    b { font-weight: 700; }
    button { font: inherit; }
    :focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }

    /* ---------- Contenedor ---------- */
    .bloque { padding: 20px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow); }
    .b-cab { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
    .b-cab h2 { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 1.05rem; font-weight: 700; letter-spacing: -.01em; }
    .h-ico { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 10px; background: var(--acc-soft); color: var(--acc); flex: none; }
    .cnt { padding: 1px 10px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: .72rem; font-weight: 700; }
    .viv { display: inline-flex; align-items: center; gap: 8px; padding: 5px 13px; border-radius: 999px; background: var(--warn-bg); color: var(--warn); font-size: .74rem; font-weight: 700; }
    .viv i { position: relative; width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
    .viv.on { background: var(--ok-bg); color: var(--ok); }
    .viv.on i::after { content: ''; position: absolute; inset: -4px; border-radius: 50%; border: 2px solid currentColor; opacity: 0; animation: latido 2s ease-out infinite; }
    @keyframes latido { 0% { transform: scale(.6); opacity: .7; } 100% { transform: scale(1.5); opacity: 0; } }
    .banner { display: flex; align-items: center; gap: 10px; margin: 0 0 14px; padding: 12px 16px; border-radius: 16px; font-size: .86rem; font-weight: 600; }
    .banner.ok { background: var(--ok-bg); color: var(--ok); }
    .banner.bad { background: var(--danger-bg); color: var(--danger); }

    /* ---------- Tarjetas de servicio ---------- */
    .srvs { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 400px), 1fr)); gap: 14px; }
    .srv { display: flex; flex-direction: column; gap: 14px; min-width: 0; padding: 18px; background: var(--soft); border: 1px solid var(--line); border-radius: 20px; transition: border-color .2s, box-shadow .2s; }
    .srv:hover { border-color: var(--line-2); box-shadow: var(--shadow-h); }
    .s-top { display: flex; align-items: flex-start; gap: 12px; }
    .s-ico { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 14px; background: var(--acc-soft); color: var(--acc); flex: none; }
    .s-tit { flex: 1; min-width: 0; }
    .s-tit h3 { margin: 0; font-size: 1rem; font-weight: 700; line-height: 1.35; overflow-wrap: anywhere; }
    .s-tit small { color: var(--muted); font-size: .78rem; }

    .estado { padding: 4px 12px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: .7rem; font-weight: 700; white-space: nowrap; }
    .estado.ok { background: var(--ok-bg); color: var(--ok); }
    .estado.azul { background: var(--info-bg); color: var(--info); }
    .estado.bad { background: var(--danger-bg); color: var(--danger); }

    .avance { display: flex; flex-direction: column; gap: 7px; padding: 12px 14px; background: var(--surface); border: 1px solid var(--line); border-radius: 16px; }
    .barra { height: 8px; border-radius: 999px; background: var(--line); overflow: hidden; }
    .barra span { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--acc), var(--pri)); transition: width .5s ease; }
    .avance small { color: var(--muted); font-size: .8rem; line-height: 1.4; }
    .avance small b { color: var(--ink); font-size: .9rem; }

    .prox { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 14px; background: var(--acc-soft); border: 1px solid color-mix(in srgb, var(--acc) 35%, var(--line)); border-radius: 18px; }
    .p-ico { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 14px; background: var(--pri); color: var(--on-pri); flex: none; }
    .p-txt { flex: 1; min-width: 160px; display: flex; flex-direction: column; gap: 1px; }
    .p-txt b { font-size: .9rem; }
    .p-txt span { color: var(--muted); font-size: .82rem; }
    .cta { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 14px; background: var(--warn-bg); border: 1px solid color-mix(in srgb, var(--warn) 30%, var(--line)); border-radius: 18px; }
    .cta p { margin: 0; flex: 1; min-width: 180px; font-size: .86rem; line-height: 1.45; color: var(--warn); }

    h4 { display: flex; align-items: center; gap: 8px; margin: 4px 0 0; font-size: .7rem; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: var(--muted); }
    h4::after { content: ''; flex: 1; height: 1px; background: var(--line); }
    .sess, .ents { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }

    /* Sesiones */
    .ses { display: flex; gap: 12px; padding: 10px 12px; background: var(--surface); border: 1px solid var(--line); border-radius: 18px; }
    .s-fecha { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 50px; min-height: 50px; padding: 4px 0; border-radius: 14px; background: var(--acc-soft); color: var(--acc-ink); flex: none; line-height: 1.1; }
    .s-fecha b { font-size: 1.1rem; font-variant-numeric: tabular-nums; }
    .s-fecha small { font-size: .64rem; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; }
    .s-cuerpo { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
    .s-cuerpo > small { color: var(--muted); font-size: .8rem; }
    .x-top { display: flex; align-items: center; gap: 4px 8px; flex-wrap: wrap; }
    .x-top b { font-size: .88rem; text-transform: capitalize; }
    .x-top small { color: var(--muted); }
    .x-top .estado { margin-left: auto; }
    .x-acc { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 3px; }
    .limite { font-size: .74rem; color: var(--muted); }

    /* Entregables */
    .ents li { display: flex; align-items: flex-start; gap: 12px; padding: 10px 12px; border-radius: 16px; background: var(--surface); border: 1px solid var(--line); }
    .ents li.hecho { background: var(--ok-bg); border-color: color-mix(in srgb, var(--ok) 25%, var(--line)); }
    .ents li div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
    .ents b { font-size: .86rem; line-height: 1.4; font-weight: 600; overflow-wrap: anywhere; }
    .ents small { color: var(--muted); font-size: .78rem; }
    .chk { display: grid; place-items: center; width: 20px; height: 20px; margin-top: 1px; border: 1.5px solid var(--line-2); border-radius: 50%; background: var(--surface); color: var(--on-pri); flex: none; }
    .chk.ok { background: var(--acc); border-color: var(--acc); }
    .chk.cur { border-color: var(--info); box-shadow: inset 0 0 0 4px var(--info-bg); }
    .et { padding: 3px 10px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: .68rem; font-weight: 700; white-space: nowrap; }
    .et.ok { background: var(--ok-bg); color: var(--ok); }
    .et.azul { background: var(--info-bg); color: var(--info); }
    .ents li.vacio-e { display: block; color: var(--muted); font-size: .84rem; background: none; border: 1px dashed var(--line-2); text-align: center; }

    /* ---------- Botones ---------- */
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 38px; padding: 0 16px; border: 1px solid var(--line-2); border-radius: 999px;
      background: var(--surface); color: var(--acc-ink); font-size: .82rem; font-weight: 600; text-decoration: none; cursor: pointer; transition: .15s; white-space: nowrap;
    }
    .btn:hover:not(:disabled) { background: var(--acc-soft); border-color: var(--acc); }
    .btn:disabled { opacity: .5; cursor: not-allowed; }
    .btn.primary { background: var(--pri); border-color: var(--pri); color: var(--on-pri); }
    .btn.primary:hover:not(:disabled) { background: var(--pri-h); border-color: var(--pri-h); }
    .btn.peligro { color: var(--danger); }
    .btn.peligro:hover:not(:disabled) { background: var(--danger-bg); border-color: var(--danger); }

    /* ---------- Modal de agenda ---------- */
    .overlay { position: fixed; inset: 0; z-index: 70; display: grid; place-items: center; padding: 16px; background: var(--veil); backdrop-filter: blur(3px); overflow-y: auto; }
    .modal { width: min(560px, 100%); max-height: 94vh; max-height: 94dvh; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; padding: 22px; background: var(--surface); border: 1px solid var(--line); border-radius: 26px; box-shadow: 0 30px 70px -20px rgb(0 0 0 / .55); animation: sube .2s ease-out; }
    .m-cab { display: flex; justify-content: space-between; align-items: center; }
    .m-cab h3 { margin: 0; font-size: 1.1rem; font-weight: 700; }
    .x { display: grid; place-items: center; width: 36px; height: 36px; border: 0; border-radius: 50%; background: none; color: var(--muted); cursor: pointer; transition: .15s; }
    .x:hover { background: var(--chip); color: var(--ink); }
    .m-err { margin: 0; padding: 10px 14px; border-radius: 14px; background: var(--warn-bg); color: var(--warn); font-size: .84rem; font-weight: 600; }
    .nota { display: flex; align-items: center; gap: 10px; margin: 0; color: var(--muted); font-size: .86rem; }
    .spin { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--line); border-top-color: var(--acc); animation: giro .7s linear infinite; flex: none; }
    @keyframes giro { to { transform: rotate(360deg); } }
    .dias { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 6px; scrollbar-width: thin; }
    .dia { display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 98px; padding: 10px 14px; border: 1px solid var(--line-2); border-radius: 18px; background: var(--surface); color: var(--ink); font-size: .82rem; font-weight: 700; text-transform: capitalize; cursor: pointer; flex: none; transition: .15s; }
    .dia small { font-weight: 500; color: var(--muted); text-transform: none; font-size: .7rem; }
    .dia:hover { border-color: var(--acc); }
    .dia.on { background: var(--pri); border-color: var(--pri); color: var(--on-pri); }
    .dia.on small { color: rgb(255 255 255 / .85); }
    .slots { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
    .slot { padding: 10px 6px; border: 1px solid var(--line-2); border-radius: 999px; background: var(--surface); color: var(--ink); font-weight: 700; font-variant-numeric: tabular-nums; cursor: pointer; transition: .15s; }
    .slot:hover { border-color: var(--acc); background: var(--acc-soft); }
    .slot.on { background: var(--pri); border-color: var(--pri); color: var(--on-pri); }
    .conf { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding-top: 14px; border-top: 1px solid var(--line); }
    .conf p { display: inline-flex; align-items: center; gap: 8px; margin: 0; font-weight: 600; text-transform: capitalize; }

    /* ---------- Estado vacío ---------- */
    .vacio-s { display: grid; justify-items: center; gap: 10px; padding: 48px 20px; text-align: center; background: var(--surface); border: 1px dashed var(--line-2); border-radius: var(--radius); }
    .vacio-s h3 { margin: 0; font-size: 1.05rem; }
    .vacio-s p { margin: 0 0 6px; max-width: 420px; color: var(--muted); line-height: 1.55; }
    .vs-ico { display: grid; place-items: center; width: 64px; height: 64px; border-radius: 20px; color: var(--acc); background: var(--acc-soft); }

    @keyframes sube { from { transform: translateY(10px); opacity: 0; } }

    /* ---------- Responsive ---------- */
    @media (max-width: 640px) {
      .bloque { padding: 14px; }
      .srv { padding: 14px; gap: 12px; }
      .prox, .cta { flex-direction: column; align-items: stretch; }
      .prox .btn, .cta .btn { width: 100%; }
      .ses { padding: 10px; gap: 10px; }
      .s-fecha { width: 44px; min-height: 44px; }
      .x-top .estado { margin-left: 0; }
      .x-acc .btn { flex: 1 1 auto; }
      .ents li { padding: 9px 10px; gap: 10px; }
    }
    @media (max-width: 560px) {
      .overlay { padding: 0; place-items: end center; }
      .modal { width: 100%; max-height: 92dvh; border-radius: 26px 26px 0 0; padding: 20px 16px calc(18px + env(safe-area-inset-bottom)); animation: hoja .25s ease-out; }
      .conf { flex-direction: column; align-items: stretch; }
      .conf .btn { width: 100%; height: 44px; }
      .slots { grid-template-columns: repeat(3, 1fr); }
    }
    @keyframes hoja { from { transform: translateY(40px); opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
  `],
})
export class MisServiciosComponent implements OnInit {
  private readonly api: MisServiciosService = inject(MisServiciosService);
  private readonly destroyRef: DestroyRef = inject(DestroyRef);
  readonly rt: TiempoRealService = inject(TiempoRealService);
  /** perucompras, menor o mayor; "general" = servicios que no están asignados a ningún módulo. */
  readonly modulo = input<string>('general');
  readonly mostrarVacio = input<boolean>(false);

  readonly datos = signal<MisServicios | null>(null);
  readonly ahora = signal<number>(Date.now());
  readonly ag = signal<Agenda | null>(null);
  readonly guardando = signal<boolean>(false);
  readonly mensaje = signal<string>('');
  readonly error = signal<string>('');

  readonly lista = computed<ServicioCli[]>(() => this.datos()?.servicios ?? []);
  readonly reglas = computed(() => this.datos()?.reglas ?? { cancelacion_horas: 24, antelacion_horas: 12 });
  readonly todasSesiones = computed<SesionAgenda[]>(() => this.lista().flatMap((s) => s.sesiones
    .filter((x) => x.estado !== 'cancelada')
    .map((x) => ({ id: x.id, inicio: x.inicio, fin: x.fin, estado: x.estado, asesor: x.asesor, enlace: x.enlace, servicio: s.servicio_nombre }))));

  readonly dias = computed(() => {
    const g = this.ag();
    if (!g) return [];
    const mapa = new Map<string, SlotCli[]>();
    for (const s of g.slots) {
      const k = this.claveDia(s.inicio);
      mapa.set(k, [...(mapa.get(k) ?? []), s]);
    }
    return [...mapa].map(([clave, slots]) => ({ clave, etiqueta: this.etiquetaDia(slots[0].inicio), slots }));
  });
  readonly slotsDia = computed<SlotCli[]>(() => this.dias().find((d) => d.clave === this.ag()?.dia)?.slots ?? []);

  constructor() {
    const t = setInterval(() => this.ahora.set(Date.now()), 30_000);  // habilita "Unirme" justo a tiempo
    this.destroyRef.onDestroy(() => clearInterval(t));
  }

  ngOnInit(): void {
    this.cargar();
    // Tiempo real: lo que el asesor marque o mueva aparece al instante
    this.rt.cambios('servicio', 'horarios').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.alCambiar());
  }

  /** Cambió un servicio, un horario de asesor o alguien agendó: se actualiza todo, incluida la ventana abierta. */
  private alCambiar(): void {
    this.cargar();
    const g = this.ag();
    if (g && !this.guardando()) this.refrescarAg(g.pid);
  }

  /** Vuelve a pedir los horarios libres sin cerrar la ventana que el cliente tiene abierta. */
  private refrescarAg(pid: number): void {
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: ZONA });
    this.api.horarios(pid, hoy, 21).subscribe({
      next: (sl) => {
        const g = this.ag();
        if (!g || g.pid !== pid) return;
        const dias = new Set(sl.map((s) => this.claveDia(s.inicio)));
        const dia = g.dia && dias.has(g.dia) ? g.dia : (sl.length ? this.claveDia(sl[0].inicio) : null);
        const sigue = !g.elegido || sl.some((s) => s.inicio === g.elegido?.inicio);
        if (!sigue) { this.mensaje.set(''); this.error.set('El horario que elegiste se acaba de ocupar. Elige otro.'); }
        this.ag.set({ ...g, slots: sl, cargando: false, dia, elegido: sigue ? g.elegido : null });
      },
      error: () => undefined,
    });
  }

  private cargar(): void {
    this.api.lista(this.modulo()).subscribe({ next: (d) => this.datos.set(d), error: () => undefined });
  }

  // ---------------- Formato ----------------
  estadoServicio(e: string): string { return ESTADO_SERVICIO[e] ?? e; }
  estadoSesion(e: string): string { return ESTADO_SESION[e] ?? e; }
  estadoEnt(e: string): string { return ESTADO_ENT[e] ?? e; }
  plataforma(p: string): string { return PLATAFORMA[p] ?? 'Videollamada'; }
  fechaCorta(iso: string): string { return new Date(iso).toLocaleDateString('es-PE', { timeZone: ZONA, day: '2-digit', month: 'short', year: 'numeric' }); }
  fechaHora(iso: string): string {
    return new Date(iso).toLocaleString('es-PE', { timeZone: ZONA, weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
  }
  hora(iso: string): string { return new Date(iso).toLocaleTimeString('es-PE', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hour12: false }); }
  /** Día y mes cortos para el recuadro de fecha de cada sesión (solo interfaz). */
  diaNum(iso: string): string { return new Date(iso).toLocaleDateString('es-PE', { timeZone: ZONA, day: '2-digit' }); }
  mesTxt(iso: string): string { return new Date(iso).toLocaleDateString('es-PE', { timeZone: ZONA, month: 'short' }).replace('.', ''); }
  private claveDia(iso: string): string { return new Date(iso).toLocaleDateString('en-CA', { timeZone: ZONA }); }
  private etiquetaDia(iso: string): string {
    return new Date(iso).toLocaleDateString('es-PE', { timeZone: ZONA, weekday: 'short', day: '2-digit', month: 'short' });
  }

  // ---------------- Estado de cada servicio ----------------
  realizadas(s: ServicioCli): number { return s.sesiones.filter((x) => x.estado === 'realizada').length; }
  visibles(s: ServicioCli): SesionCli[] { return s.sesiones.filter((x) => x.estado !== 'cancelada'); }

  proxima(s: ServicioCli): SesionCli | null {
    const t = this.ahora();
    return s.sesiones
      .filter((x) => x.estado === 'programada' && new Date(x.fin).getTime() > t)
      .sort((a, b) => a.inicio.localeCompare(b.inicio))[0] ?? null;
  }

  /** "Unirme" se habilita 15 minutos antes y hasta 30 minutos después del final. */
  puedeUnirse(x: SesionCli): boolean {
    const t = this.ahora();
    return x.estado === 'programada' && !!x.enlace
      && t >= new Date(x.inicio).getTime() - 15 * 60_000 && t <= new Date(x.fin).getTime() + 30 * 60_000;
  }

  // ---------------- Agendar, reprogramar y cancelar ----------------
  abrirAg(pid: number, sesionId: number | null): void {
    this.mensaje.set(''); this.error.set('');
    this.ag.set({ pid, sesionId, slots: [], cargando: true, dia: null, elegido: null });
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: ZONA });
    this.api.horarios(pid, hoy, 21).subscribe({
      next: (sl) => this.ag.update((g) => (g ? { ...g, slots: sl, cargando: false, dia: sl.length ? this.claveDia(sl[0].inicio) : null } : g)),
      error: (e: HttpErrorResponse) => { this.ag.update((g) => (g ? { ...g, cargando: false } : g)); this.error.set(this.msg(e)); },
    });
  }

  cerrarAg(): void { this.ag.set(null); }
  elegirDia(clave: string): void { this.ag.update((g) => (g ? { ...g, dia: clave, elegido: null } : g)); }
  elegirSlot(s: SlotCli): void { this.error.set(''); this.ag.update((g) => (g ? { ...g, elegido: s } : g)); }

  confirmar(): void {
    const g = this.ag();
    if (!g || !g.elegido || this.guardando()) return;
    this.guardando.set(true);
    const obs = g.sesionId === null
      ? this.api.agendar(g.pid, g.elegido.inicio)
      : this.api.cambiar(g.sesionId, { accion: 'reprogramar', inicio: g.elegido.inicio });
    obs.subscribe({
      next: () => {
        this.guardando.set(false);
        this.ag.set(null);
        this.mensaje.set('Listo. Te enviamos un correo con la fecha, la hora y el enlace de tu sesión.');
        this.cargar();
      },
      error: (e: HttpErrorResponse) => {
        this.guardando.set(false);
        this.error.set(this.msg(e));
        this.abrirAg(g.pid, g.sesionId);  // el horario pudo ocuparse: se vuelve a mostrar la lista
      },
    });
  }

  cancelar(x: SesionCli): void {
    if (!confirm('¿Cancelar esta sesión? Podrás agendar otra mientras te queden sesiones incluidas.')) return;
    this.api.cambiar(x.id, { accion: 'cancelar' }).subscribe({
      next: () => { this.error.set(''); this.mensaje.set('Sesión cancelada.'); this.cargar(); },
      error: (e: HttpErrorResponse) => { this.mensaje.set(''); this.error.set(this.msg(e)); },
    });
  }

  private msg(e: HttpErrorResponse): string {
    const d = e.error?.detail;
    return typeof d === 'string' ? d : 'No se pudo conectar con el servidor';
  }
}