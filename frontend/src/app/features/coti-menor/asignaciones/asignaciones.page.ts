import {
  ChangeDetectionStrategy, Component, HostListener, OnInit, computed, effect, inject, signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';

import { VisorDocComponent } from '../../../shared/visor-doc/visor-doc.component';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { interval } from 'rxjs';
import { API, ApiService, Contrato } from '../../../core/api';
import { AuthService } from '../../../core/auth.service';
import { TiempoRealService } from '../../../core/tiempo-real.service';
import { IconComponent } from '../../../shared/icon.component';
import { CotizarModalComponent } from '../cotizar/cotizar-modal.component';
import {
  Ambito, AsigContrato, Asignacion, AsignacionesService, ESTADOS_ASIG, EstadoAsig, LISTA_ESTADOS, Miembro,
} from './asignaciones.service';

type TipoVisor = 'pdf' | 'imagen' | 'docx' | 'otro';
interface Visor { nombre: string; url: string; tipo: TipoVisor; id?: string | number; }
interface Est { tipo: 'ok' | 'warn' | 'danger' | 'off'; label: string; valor: string; }

interface FiltroMenor {
  id: number; nombre: string; incluir: string[]; excluir: string[];
  objeto: string; compartido: number; autor: string; es_mio: boolean; conteo: number;
}


@Component({
  selector: 'app-asignaciones',
  standalone: true,
  imports: [
    VisorDocComponent,
    IconComponent,
    CotizarModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../contrataciones/contrataciones.page.css',

  template: `
    <main class="wrap">

      <header class="cab">
        <div>
          <h2>Asignaciones</h2>
          <p class="sub">Contrataciones que te asignaron tus compañeros o que tú te asignaste.</p>
        </div>
        <span class="live" [class.on]="rt.conectado()"><i class="dot"></i>{{ rt.conectado() ? 'En vivo' : 'Reconectando…' }}</span>
      </header>

      <section class="filtros">
        <div class="f-row">
          <div class="seg" role="group" aria-label="Ámbito">
            <button type="button" [class.on]="ambito() === 'mias'" (click)="setAmbito('mias')">Para mí</button>
            <button type="button" [class.on]="ambito() === 'enviadas'" (click)="setAmbito('enviadas')">Las que asigné</button>
            @if (auth.esAdmin()) {
              <button type="button" [class.on]="ambito() === 'todas'" (click)="setAmbito('todas')">Todas</button>
            }
          </div>
          <div class="tipos">
            <button type="button" class="pill" [class.on]="filtro() === ''" (click)="setFiltro('')">Todas <span class="cnt">{{ conteos()[''] ?? 0 }}</span></button>
            @for (s of estados; track s) {
              <button type="button" class="pill" [class.on]="filtro() === s" (click)="setFiltro(s)">{{ nombreEstado(s) }} <span class="cnt">{{ conteos()[s] ?? 0 }}</span></button>
            }
          </div>
        </div>
      </section>

      <div class="resumen">
        <span>Mostrando <b>{{ items().length }}</b> {{ items().length === 1 ? 'asignación' : 'asignaciones' }}</span>
      </div>

      @if (error()) {
        <p class="error"><app-icon name="alert" [size]="16" /> {{ error() }}</p>
      }

      <!-- ===== Cards (igual que Contrataciones) ===== -->
      <div class="grid">
        @for (a of items(); track a.id) {
          @let e = est(a.id_estado, a.estado_contrato, a.fec_ini_cot, a.fec_fin_cot);
          @let disp = disponible(a.id_estado, a.fec_ini_cot, a.fec_fin_cot);
          @let ini = fechaPartes(a.fec_ini_cot);
          @let fin = fechaPartes(a.fec_fin_cot);
          @let q = asgQuien(a);
          <article class="card cd t-{{ e.tipo }}" [class.disp]="disp" [class.nueva]="esNueva(a)" [attr.data-obj]="a.objeto"
                  (click)="abrir(a)" tabindex="0" (keyup.enter)="abrir(a)">
            <div class="cd-in">

              <div class="cd-head">
                <span class="badge e{{ a.id_estado }}">{{ a.estado_contrato }}</span>
                <span class="cd-tipo" [title]="tipoLabel(a.objeto)">{{ tipoLabel(a.objeto) }}</span>
                @if (esNueva(a)) { <span class="tag-nueva">Nueva</span> }
              </div>

              <div class="cd-code">
                <b [title]="a.codigo">{{ a.codigo }}</b>
                <button type="button" class="cp" title="Copiar código"
                        [attr.aria-label]="'Copiar código ' + a.codigo" (click)="copiar(a.codigo, $event)">
                  <svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>
                </button>
              </div>

              <h3 [title]="a.descripcion">{{ a.descripcion }}</h3>

              <div class="ent" [title]="a.entidad"><app-icon name="building" [size]="14" /> <span>{{ a.entidad }}</span></div>

              <div class="asg">
                <span class="av sm t{{ tono(q.id) }}">{{ iniciales(q.nombre) }}</span>
                <div class="asg-txt">
                  <b>{{ asgTitulo(a) }}</b>
                  <small>{{ asgSub(a) }}</small>
                </div>
                @if (puedeEditar(a.para_id)) {
                  <select class="sel-est" aria-label="Cambiar estado de la asignación"
                          (click)="$event.stopPropagation()" (keyup.enter)="$event.stopPropagation()"
                          (change)="cambiarEstado(a.id, $any($event.target).value)">
                    @for (s of estados; track s) {
                      <option [value]="s" [selected]="a.estado === s">{{ nombreEstado(s) }}</option>
                    }
                  </select>
                } @else {
                  <span class="asig-est e-{{ a.estado }}">{{ nombreEstado(a.estado) }}</span>
                }
              </div>

              @if (a.nota) { <p class="nota" [title]="a.nota">“{{ a.nota }}”</p> }

              <div class="dat">
                <div class="dc">
                  <small>Inicio</small>
                  <b class="f">{{ ini.dia }}</b>
                  @if (ini.hora) { <em>{{ ini.hora }}</em> }
                </div>
                <div class="dc">
                  <small>Vence</small>
                  <b class="f">{{ fin.dia }}</b>
                  @if (fin.hora) { <em>{{ fin.hora }}</em> }
                </div>
                <div class="dc">
                  @if (e.label.toLowerCase().startsWith('inicia')) {
                    <small>Inicia en</small>
                    <b class="warn">{{ inicioEn(a.fec_ini_cot) }}</b>
                  } @else {
                    <small>{{ e.label.toLowerCase().startsWith('queda') ? 'Cierra en' : e.label }}</small>
                    <b class="{{ e.tipo }}">{{ e.valor }}</b>
                  }
                </div>
                <div class="dc">
                  <small>Archivos</small>
                  <b><app-icon name="clip" [size]="13" /> {{ conteoArch()[a.id_contrato] ?? '—' }}</b>
                </div>
              </div>

              @if (a.id_estado === 2) {
                <div class="cd-bar" aria-hidden="true"><i [style.width.%]="progreso(a.id_estado, a.fec_ini_cot, a.fec_fin_cot)"></i></div>
              }
            </div>

            <div class="dock" role="toolbar" aria-label="Acciones de la asignación"
                (click)="$event.stopPropagation()" (keyup.enter)="$event.stopPropagation()">
              <button type="button" class="ib seg" [class.on]="siguiendo().has(a.id_contrato)" [attr.aria-pressed]="siguiendo().has(a.id_contrato)"
                      [attr.title]="siguiendo().has(a.id_contrato) ? 'Dejar de seguir' : 'Seguir'" aria-label="Seguir" (click)="toggleSeguir(a)">
                <svg class="bm" viewBox="0 0 24 24"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
              </button>

              @if (auth.puede('menor:cotizar')) {
                @if (a.para_id !== auth.usuario()?.id) {
                  <button type="button" class="ib me" title="Asignarme" aria-label="Asignarme" (click)="asignarRapido(a, auth.usuario()?.id)">
                    <svg viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m16 11 2 2 4-4"/></svg>
                  </button>
                }
                <button type="button" class="ib otro" title="Asignar a otra persona" aria-label="Asignar a otra persona" (click)="abrirAsignar(a)">
                  <svg viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>
                </button>
              }

              @if (puedeQuitar(a.por_id, a.para_id)) {
                <button type="button" class="ib des" [attr.title]="a.por_id === a.para_id ? 'Quitar mi auto-asignación' : 'Quitar asignación'"
                        aria-label="Quitar asignación" (click)="quitar(a.id, a.codigo)">
                  <svg viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 11h-6"/></svg>
                </button>
              }

              @if (disp) {
                <button type="button" class="ib cot" title="Cotizar" aria-label="Cotizar" (click)="cotizar(a)">
                  <svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5M9 14l2 2 4-4"/></svg>
                  <span class="lbl">Cotizar</span>
                </button>
              }
            </div>

            <div class="cd-foot">
              <span class="publicado" [title]="'Publicado: ' + fecha(a.fec_publica)">
                <app-icon name="clock" [size]="13" /> Publicado {{ hace(a.fec_publica) }}
              </span>
            </div>
          </article>
        } @empty {
          @if (cargando()) {
            @for (i of [1, 2, 3, 4]; track i) { <div class="card skeleton"></div> }
          } @else {
            <p class="vacio"><app-icon name="folder" [size]="28" /> No hay asignaciones aquí todavía</p>
          }
        }
      </div>
    </main>

    <!-- ===== Drawer de detalle (igual que Contrataciones) ===== -->
    @if (sel(); as d) {
      <div class="overlay" (click)="cerrar()">
        <aside class="panel" role="dialog" aria-modal="true" [attr.aria-label]="'Contrato ' + d.codigo" (click)="$event.stopPropagation()">
          @let pub = fechaPartes(d.fec_publica);
          @let ini = fechaPartes(d.fec_ini_cot);
          @let fin = fechaPartes(d.fec_fin_cot);

          <header class="p-head">
            <span class="tile lg"><app-icon name="file" [size]="22" /></span>
            <div class="p-id">
              <div class="p-title">
                <h2>{{ d.codigo }}</h2>
                <span class="badge e{{ d.id_estado }}">{{ d.estado }}</span>
              </div>
              <div class="p-meta">
                <span><small>Objeto</small><b>{{ d.objeto || '—' }}</b></span>
                <span><small>Publicado</small><b>{{ pub.dia }} {{ pub.hora }}</b></span>
                <span><small>Inicio</small><b>{{ ini.dia }} {{ ini.hora }}</b></span>
                <span><small>Vence</small><b>{{ fin.dia }} {{ fin.hora }}</b></span>
              </div>
              <p class="p-ent"><app-icon name="building" [size]="14" /> {{ d.entidad }}</p>
            </div>
            <button class="x" aria-label="Cerrar (Esc)" (click)="cerrar()"><app-icon name="x" [size]="18" /></button>
          </header>

          <div class="p-body">

            <section class="desc">
              <h3 class="p-sec"><app-icon name="file" [size]="15" /> Descripción</h3>
              <p class="p-desc">{{ d.descripcion }}</p>
              @if (d.area_usuaria || d.tipo_invitacion) {
                <div class="p-tags">
                  @if (d.area_usuaria) {
                    <span class="p-tag"><small>Área usuaria</small>{{ d.area_usuaria }}</span>
                  }
                  @if (d.tipo_invitacion) {
                    <span class="p-tag"><small>Tipo de invitación</small>{{ d.tipo_invitacion }}</span>
                  }
                </div>
              }
            </section>

            @if (!auth.esSuperadmin()) {
              <section>
                <h3 class="p-sec"><app-icon name="tag" [size]="15" /> Agregar palabra clave a mis líneas</h3>
                <div class="kw-sug">
                  @for (p of palabrasDe(d.descripcion); track p) {
                    <button type="button" [class.on]="palabra() === p" (click)="palabra.set(p)">{{ p }}</button>
                  }
                </div>
                <div class="kw-form">
                  <input placeholder="Palabra o frase" [value]="palabra()" (input)="palabra.set($any($event.target).value)" />
                  <select aria-label="Línea de negocio" (change)="lineaDest.set($any($event.target).value)">
                    <option value="" [selected]="!lineaDest()">Elegir línea…</option>
                    @for (f of filtros(); track f.id) {
                      @if (f.es_mio) { <option [value]="f.id" [selected]="lineaDest() === '' + f.id">{{ f.nombre }}</option> }
                    }
                    <option value="nueva" [selected]="lineaDest() === 'nueva'">+ Crear línea nueva</option>
                  </select>
                  @if (lineaDest() === 'nueva') {
                    <input placeholder="Nombre de la línea" maxlength="60" [value]="lineaNueva()" (input)="lineaNueva.set($any($event.target).value)" />
                  }
                  <button type="button" class="btn primary" (click)="guardarPalabra()">Guardar palabra</button>
                </div>
                @if (msgPalabra()) { <p class="muted" role="status">{{ msgPalabra() }}</p> }
              </section>
            }

            <section class="arch">
              <h3 class="p-sec"><app-icon name="clip" [size]="15" /> Archivos
                @if (d.archivos) { <span class="count">{{ d.archivos.length }}</span> }
              </h3>

              @if (d.archivos === undefined) {
                <div class="sk-line"></div><div class="sk-line"></div>
              } @else if (d.archivos.length === 0) {
                <p class="muted">Este contrato no tiene archivos.</p>
              } @else {
                <ul class="files">
                  @for (f of d.archivos; track $index) {
                    <li>
                      <button class="file" (click)="abrirArchivo(f)">
                        <span class="f-ico"><app-icon name="file" [size]="16" /></span>
                        <span class="f-name">{{ archivoNombre(f) }}</span>
                        <app-icon name="eye" [size]="15" />
                      </button>
                      <button type="button" class="f-ia" (click)="abrirArchivo(f, true)" title="Preguntarle a GIA sobre este documento" aria-label="Abrir con GIA">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3M5 6v4M19 14v4M10 2v2M7 8H3M21 16h-4M11 3H9"/></svg>
                      </button>
                    </li>
                  }
                </ul>
              }
            </section>

            <section class="asig">
              <h3 class="p-sec">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></svg>
                Asignación
                @if (asigsVista().length) { <span class="count">{{ asigsVista().length }}</span> }
              </h3>

              @if (asigsVista().length) {
                <div class="asig-list">
                  @for (g of asigsVista(); track g.id) {
                    <div class="asig-item">
                      <span class="av sm t{{ tono(g.para_id) }}">{{ iniciales(g.para_nombre) }}</span>
                      <div class="ai-txt">
                        <b>{{ g.para_id === auth.usuario()?.id ? 'Tú' : g.para_nombre }}</b>
                        <small>{{ g.por_id === g.para_id ? 'auto-asignada' : 'por ' + g.por_nombre }} · {{ hace(g.creado_en) }}</small>
                      </div>
                      <div class="asig-ctl">
                        @if (puedeEditar(g.para_id)) {
                          <select class="sel-est" aria-label="Cambiar estado de la asignación"
                                  (change)="cambiarEstado(g.id, $any($event.target).value)">
                            @for (s of estados; track s) {
                              <option [value]="s" [selected]="g.estado === s">{{ nombreEstado(s) }}</option>
                            }
                          </select>
                        } @else {
                          <span class="asig-est e-{{ g.estado }}">{{ nombreEstado(g.estado) }}</span>
                        }
                        @if (puedeQuitar(g.por_id, g.para_id)) {
                          <button type="button" class="mini-btn" aria-label="Quitar asignación" title="Quitar asignación" (click)="quitar(g.id, d.codigo)">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>
                          </button>
                        }
                      </div>
                    </div>
                  }
                </div>
              } @else {
                <p class="muted">Aún no está asignada a nadie.</p>
              }

              @if (selAsig()?.nota; as nota) { <p class="nota full">“{{ nota }}”</p> }

              @if (auth.puede('menor:cotizar')) {
                <div class="equipo" role="radiogroup" aria-label="Asignar a">
                  @for (m of equipo(); track m.id) {
                    <button type="button" class="miembro" role="radio"
                            [class.on]="asigQuien() === '' + m.id"
                            [attr.aria-checked]="asigQuien() === '' + m.id"
                            [attr.title]="m.nombre"
                            (click)="asigQuien.set(asigQuien() === '' + m.id ? '' : '' + m.id)">
                      <span class="av t{{ tono(m.id) }}">
                        {{ iniciales(m.nombre) }}
                        <span class="chk-badge">
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg>
                        </span>
                      </span>
                      <span class="m-name">{{ m.id === auth.usuario()?.id ? 'Yo' : m.nombre }}</span>
                    </button>
                  }
                </div>

                <div class="asig-form">
                  <input placeholder="Nota (opcional)" maxlength="300" [value]="asigNota()"
                         (input)="asigNota.set($any($event.target).value)" />
                  <button type="button" class="btn primary" [disabled]="asignando() || !asigQuien()" (click)="asignar()">
                    {{ asignando() ? 'Asignando…' : 'Asignar' }}
                  </button>
                </div>
                @if (errorAsig()) { <p class="sesion-error">{{ errorAsig() }}</p> }
              }
            </section>

            <section class="crono">
              <h3 class="p-sec"><app-icon name="calendar" [size]="15" /> Cronograma de la contratación</h3>
              @if (d.archivos === undefined) {
                <div class="sk-line"></div><div class="sk-line"></div>
              } @else if (d.cronograma?.length) {
                <div class="tl" tabindex="0" aria-label="Línea de tiempo del cronograma">
                  <ol class="tl-track">
                    @for (e of d.cronograma; track $index) {
                      @let st = estadoEtapa(e);
                      @let ei = fechaPartes(e.inicio);
                      @let ef = fechaPartes(e.fin);
                      <li class="tl-item {{ st }}">
                        <span class="tl-dot"></span>
                        <b class="tl-tit" [title]="e.etapa">{{ e.etapa }}</b>
                        <div class="tl-par">
                          <span class="tl-d" [title]="fecha(e.inicio)">
                            <small>Inicio</small>
                            <strong>{{ ei.dia }}</strong>
                            <em>{{ ei.hora }}</em>
                          </span>
                          <span class="tl-d" [title]="fecha(e.fin)">
                            <small>Fin</small>
                            <strong>{{ ef.dia }}</strong>
                            <em>{{ ef.hora }}</em>
                          </span>
                        </div>
                      </li>
                    }
                  </ol>
                </div>
              } @else {
                <p class="muted">Sin cronograma disponible.</p>
              }
            </section>

            <section class="items">
              <h3 class="p-sec"><app-icon name="tag" [size]="15" /> Ítems registrados
                @if (d.items?.length) { <span class="count">{{ d.items!.length }}</span> }
                @if (d.items?.length) { <small class="hint">Pasa el cursor o haz clic en una fila para leer el texto completo</small> }
              </h3>
              @if (d.archivos === undefined) {
                <div class="sk-line"></div>
              } @else if (d.items?.length) {
                <div class="tb-scroll">
                  <table class="mini-tabla">
                    <thead>
                      <tr><th>N°</th><th>CUBSO</th><th>Descripción</th><th>Cant.</th><th>Unidad</th><th>Lugar</th>
                        @if (d.id_estado !== 2) { <th>Resultado</th> }
                      </tr>
                    </thead>
                    <tbody>
                      @for (i of d.items; track i.n) {
                        <tr class="it-row" [class.open]="itemAbierto() === i.n" (click)="toggleItem(i.n)">
                          <td>{{ i.n }}</td>
                          <td>{{ i.cubso }}</td>
                          <td class="it-cell" [title]="i.descripcion + (i.detalle ? ' · ' + i.detalle : '')">
                            <div class="it-txt">{{ i.descripcion }}@if (i.detalle) { <small class="it-det">{{ i.detalle }}</small> }</div>
                          </td>
                          <td>{{ i.cantidad }}</td>
                          <td>{{ i.unidad }}</td>
                          <td class="it-cell it-lugar" [title]="i.lugar"><div class="it-txt">{{ i.lugar }}</div></td>
                          @if (d.id_estado !== 2) {
                            <td>
                              @if (i.resultado) {
                                <span class="res" [class.res-des]="i.resultado.toUpperCase().startsWith('DESIERT')">{{ i.resultado }}</span>
                                @if (i.razon_social) { <small class="it-det">{{ i.razon_social }}@if (i.ruc) { · RUC {{ i.ruc }} }</small> }
                                @if (i.precio_total != null) { <small class="it-det"><b>{{ i.moneda || 'S/' }} {{ i.precio_total }}</b></small> }
                              } @else {
                                <span class="muted">Sin resultado aún</span>
                              }
                            </td>
                          }
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p class="muted">Sin ítems registrados.</p>
              }
            </section>
          </div>
        </aside>
      </div>
    }

    <!-- ===== Modal de documento (encima del drawer) ===== -->
    @if (visor(); as v) {
      <app-visor-doc [nombre]="v.nombre" [url]="v.url" [tipo]="v.tipo" [id]="v.id ?? null"
                     [idContrato]="sel()?.id_contrato ?? null" [conChat]="conChat()" (cerrar)="cerrarVisor()" />
    }


    @if (asignarA(); as c) {
      <div class="as-bg" (click)="asignarA.set(null)">
        <div class="as-box" role="dialog" aria-modal="true" aria-label="Asignar responsable" (click)="$event.stopPropagation()">
          <header class="as-h">
            <div>
              <b>Asignar responsable</b>
              <small>{{ c.codigo }}</small>
            </div>
            <button type="button" class="x" aria-label="Cerrar" (click)="asignarA.set(null)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
            </button>
          </header>
          <p class="as-sub">Toca a la persona para asignarle este contrato.</p>
          <div class="as-grid">
            @for (m of equipo(); track m.id) {
              <button type="button" class="miembro" [disabled]="asignando()" [attr.title]="m.nombre" (click)="asignarRapido(c, m.id)">
                <span class="av t{{ tono(m.id) }}">{{ iniciales(m.nombre) }}</span>
                <span class="m-name">{{ m.id === auth.usuario()?.id ? 'Yo' : m.nombre }}</span>
              </button>
            } @empty {
              <span class="muted">Cargando equipo…</span>
            }
          </div>
          @if (errorAsig()) { <p class="sesion-error">{{ errorAsig() }}</p> }
        </div>
      </div>
    }


    <!-- ===== Modal de cotizar ===== -->
    @if (cotizando(); as cz) {
      <app-cotizar-modal [contrato]="cz" (cerrar)="cerrarCotizar()" />
    }

    <!-- ===== Loader de descarga (Word, Excel, etc.) ===== -->
    @if (descargando()) {
      <div class="ld-bg" role="status" aria-live="polite">
        <div class="ld">
          <span class="ring"></span>
          <b>Preparando descarga…</b>
          <small class="ld-name">{{ descargando() }}</small>
          <span class="bar"><i></i></span>
        </div>
      </div>
    }

    @if (copiado()) {
      <div class="toast-copia" role="status" aria-live="polite">Código copiado</div>
    }
  `,
  styles: [`
    /* Solo lo propio de Asignaciones; el resto viene de contrataciones.page.css */
    .cab { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
    .cab h2 { margin: 0; font-size: 1.35rem; font-weight: 700; letter-spacing: -.01em; }
    .sub { margin: 4px 0 0; color: var(--muted); font-size: .86rem; }
    .live { display: inline-flex; align-items: center; gap: 6px; padding: 6px 14px; border-radius: 999px; font-size: .76rem; font-weight: 700; background: var(--warn-bg); color: var(--warn); }
    .live.on { background: var(--ok-bg); color: var(--ok); }
    .live .dot { margin: 0; }
    .filtros .f-row { justify-content: space-between; }

    .c-sub { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .tag-nueva { flex: none; padding: 2px 9px; border-radius: 999px; background: var(--acc); color: var(--on-pri); font-size: .66rem; font-weight: 700; letter-spacing: .04em; }
    .card.nueva { border-color: var(--acc); box-shadow: 0 0 0 3px var(--acc-soft), var(--shadow); }

    .asg { display: flex; align-items: center; gap: 8px; padding: 6px 8px 6px 6px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }
    .asg .av.sm { width: 28px; height: 28px; font-size: .66rem; }
    .asg-txt { display: flex; flex-direction: column; flex: 1; min-width: 0; line-height: 1.2; }
    .asg-txt b { font-size: .8rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .asg-txt small { font-size: .7rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .asg .asig-est { flex: none; }

    .sel-est { flex: none; height: 28px; max-width: 110px; padding: 0 8px; border-radius: 999px; border: 1px solid var(--line-2); background: var(--surface); color: var(--ink); font: inherit; font-size: .74rem; font-weight: 600; outline: 0; cursor: pointer; }
    .sel-est:focus { border-color: var(--acc); box-shadow: 0 0 0 3px var(--ring); }

    .nota { margin: 0; padding: 8px 12px; border-radius: 12px; background: var(--soft); font-size: .8rem; font-style: italic; color: var(--muted);
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .nota.full { display: block; margin: 0 0 12px; -webkit-line-clamp: unset; }

    .asig-item { flex-wrap: wrap; }
    .asig-ctl { display: flex; align-items: center; gap: 6px; flex: none; margin-left: auto; }
    .mini-btn { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; border: 1px solid var(--line-2); background: var(--surface); color: var(--muted); transition: .15s; }
    .mini-btn:hover { border-color: var(--danger); color: var(--danger); background: var(--danger-bg); }

    .files li {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .files li .file {
      flex: 1;
      min-width: 0;
    }

    .f-ia {
      display: grid;
      place-items: center;
      width: 36px;
      height: 36px;
      flex: none;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: #8b5cf6;
      cursor: pointer;
      transition: background .15s;
    }

    .f-ia:hover,
    .f-ia:focus-visible {
      background: rgb(139 92 246 / 12%);
    }

    .f-ia:focus-visible {
      outline: 2px solid #8b5cf6;
      outline-offset: 2px;
    }

  `],
})
export class AsignacionesPage implements OnInit {
  private readonly asigApi: AsignacionesService = inject(AsignacionesService);
  private readonly api: ApiService = inject(ApiService);
  private readonly sanitizer: DomSanitizer = inject(DomSanitizer);
  readonly auth: AuthService = inject(AuthService);
  readonly rt: TiempoRealService = inject(TiempoRealService);


  private readonly http: HttpClient = inject(HttpClient);

  // ---- Copiar código ----
  readonly copiado = signal<string>('');
  private copiadoT: ReturnType<typeof setTimeout> | null = null;

  // ---- Seguir (marca por usuario) ----
  readonly siguiendo = signal<Set<number>>(new Set<number>());

  // ---- Asignar a otra persona (modal) ----
  readonly asignarA = signal<Asignacion | null>(null);

  // ---- Palabra clave desde el detalle ----
  readonly filtros = signal<FiltroMenor[]>([]);
  readonly palabra = signal<string>('');
  readonly lineaDest = signal<string>('');
  readonly lineaNueva = signal<string>('');
  readonly msgPalabra = signal<string>('');

  // ---- Lista ----
  readonly estados: EstadoAsig[] = LISTA_ESTADOS;
  readonly ambito = signal<Ambito>('mias');
  readonly filtro = signal<'' | EstadoAsig>('');
  readonly items = signal<Asignacion[]>([]);
  readonly cargando = signal<boolean>(false);

  readonly conteos = signal<Record<string, number>>({});

  private refrescarConteos(): void {
    this.asigApi.listar(this.ambito(), '').subscribe({
      next: (t) => {
        const c: Record<string, number> = { '': t.length };
        for (const a of t) c[a.estado] = (c[a.estado] ?? 0) + 1;
        this.conteos.set(c);
      },
      error: () => undefined,
    });
  }
  readonly error = signal<string>('');
  /** Ids que llegaron sin ver: conservan la etiqueta "Nueva" mientras estés en esta pantalla. */
  private readonly nuevas = signal<Set<number>>(new Set<number>());

  // ---- Detalle (drawer) ----
  readonly sel = signal<Contrato | null>(null);
  private readonly selAsigId = signal<number | null>(null);
  readonly selAsig = computed<Asignacion | null>(() => {
    const id = this.selAsigId();
    return id === null ? null : this.items().find((x) => x.id === id) ?? null;
  });
  readonly conteoArch = signal<Partial<Record<number, number>>>({});
  readonly itemAbierto = signal<number | null>(null);
  toggleItem(n: number): void { this.itemAbierto.set(this.itemAbierto() === n ? null : n); }

  // ---- Asignación del contrato abierto ----
  readonly equipo = signal<Miembro[]>([]);
  readonly asigsContrato = signal<AsigContrato[]>([]);
  readonly asigQuien = signal<string>('');
  readonly asigNota = signal<string>('');
  readonly asignando = signal<boolean>(false);
  readonly errorAsig = signal<string>('');
  /** Con permiso de cotizar ves todas las asignaciones del contrato; sin él, solo la que abriste. */
  readonly asigsVista = computed<AsigContrato[]>(() => {
    if (this.auth.puede('menor:cotizar')) return this.asigsContrato();
    const a = this.selAsig();
    return a
      ? [{ id: a.id, para_id: a.para_id, para_nombre: a.para_nombre, por_id: a.por_id, por_nombre: a.por_nombre, estado: a.estado, creado_en: a.creado_en }]
      : [];
  });

  // ---- Cotizar ----
  readonly cotizando = signal<Contrato | null>(null);

  // ---- Visor de documentos ----
  readonly visor = signal<Visor | null>(null);
  readonly visorCargando = signal<boolean>(false);
  private visorT0 = 0;
  readonly descargando = signal<string>('');
  readonly visorUrl = computed<SafeResourceUrl | null>(() => {
    const v = this.visor();
    return v && v.tipo === 'pdf' ? this.sanitizer.bypassSecurityTrustResourceUrl(v.url) : null;
  });

  constructor() {
    // Tiempo real: cualquier cambio de asignaciones recarga la lista (salvo el aviso de "vistas")
    this.rt.eventos.pipe(takeUntilDestroyed()).subscribe((ev) => {
      if (ev.tipo === 'vistas') return;
      this.cargar();
      const s = this.sel();
      if (s) this.cargarAsignacionesContrato(s.id_contrato);
    });

    // Bloquea el scroll del fondo mientras haya drawer o modal abierto
    effect(() => {
      document.body.style.overflow = this.sel() || this.visor() || this.cotizando() || this.asignarA() ? 'hidden' : '';
    });
  }

  ngOnInit(): void { this.cargar(); this.cargarFiltros(); }

  // Esc: primero cierra el documento, luego el drawer (el modal de cotizar maneja su propio Esc)
  @HostListener('document:keydown.escape')
  onEsc(): void {
    if (this.cotizando()) return;
    if (this.asignarA()) { this.asignarA.set(null); return; }
    if (this.visor()) this.cerrarVisor();
    else if (this.sel()) this.cerrar();
  }

  // ---- Carga ----
  setAmbito(a: Ambito): void { this.ambito.set(a); this.cargar(); }
  setFiltro(f: '' | EstadoAsig): void { this.filtro.set(f); this.cargar(); }

  cargar(): void {
    this.cargando.set(true);
    this.asigApi.listar(this.ambito(), this.filtro()).subscribe({
      next: (l) => {
        this.items.set(l);
        this.cargando.set(false);
        this.error.set('');
        this.refrescarConteos();
        if (this.ambito() === 'mias') this.marcarVistas(l);
      },
      error: (e: HttpErrorResponse) => {
        this.cargando.set(false);
        this.error.set(typeof e.error?.detail === 'string' ? e.error.detail : 'No se pudo cargar');
      },
    });
  }

  private marcarVistas(l: Asignacion[]): void {
    const sinVer = l.filter((a) => !a.visto_en);
    if (!sinVer.length) return;
    this.nuevas.update((s) => new Set<number>([...s, ...sinVer.map((a) => a.id)]));
    this.asigApi.marcarVistas().subscribe({
      next: () => this.rt.sinVer.set(0),
      error: () => undefined,
    });
  }

  esNueva(a: Asignacion): boolean { return this.nuevas().has(a.id); }

  /** Arma un Contrato mínimo a partir de la asignación (lo completa el detalle del servidor). */
  private aContrato(a: Asignacion): Contrato {
    return {
      id_contrato: a.id_contrato,
      codigo: a.codigo,
      descripcion: a.descripcion,
      entidad: a.entidad,
      objeto: a.objeto,
      id_estado: a.id_estado,
      estado: a.estado_contrato,
      fec_publica: a.fec_publica,
      fec_ini_cot: a.fec_ini_cot,
      fec_fin_cot: a.fec_fin_cot,
    } as unknown as Contrato;
  }

  // ---- Detalle ----
  abrir(a: Asignacion): void {
    const base = this.aContrato(a);
    this.selAsigId.set(a.id);
    this.itemAbierto.set(null);
    this.palabra.set(''); this.lineaDest.set(''); this.lineaNueva.set(''); this.msgPalabra.set('');
    this.errorAsig.set('');
    this.sel.set({ ...base, archivos: undefined });
    this.cargarAsignacionesContrato(a.id_contrato);
    this.api.detalle(a.id_contrato).subscribe({
      next: (d: Contrato) => {
        if (this.sel()?.id_contrato === d.id_contrato) this.sel.set(d);
        if (d.archivos) {
          const n = d.archivos.length;
          this.conteoArch.update((m: Partial<Record<number, number>>) => ({ ...m, [d.id_contrato]: n }));
        }
      },
      error: () => {
        if (this.sel()?.id_contrato === a.id_contrato) this.sel.set({ ...base, archivos: [] });
      },
    });
  }

  cerrar(): void {
    this.sel.set(null);
    this.selAsigId.set(null);
    this.visor.set(null);
  }

  cotizar(a: Asignacion): void {
    if (!this.auth.puede('menor:cotizar')) { this.abrir(a); return; }
    this.cotizando.set(this.aContrato(a));
  }

  /** Al cerrar el modal de cotizar se refresca la lista para ver el estado nuevo */
  cerrarCotizar(): void { this.cotizando.set(null); this.cargar(); }

  // ---- Asignaciones ----
  private cargarAsignacionesContrato(id: number): void {
    if (!this.auth.puede('menor:cotizar')) return;
    this.asigApi.deContrato(id).subscribe({
      next: (l: AsigContrato[]) => { if (this.sel()?.id_contrato === id) this.asigsContrato.set(l); },
      error: () => this.asigsContrato.set([]),
    });
    if (!this.equipo().length) {
      this.asigApi.equipo().subscribe({ next: (e: Miembro[]) => this.equipo.set(e), error: () => undefined });
    }
  }

  asignar(): void {
    const c = this.sel();
    const para = Number(this.asigQuien());
    if (!c || this.asignando()) return;
    if (!para) { this.errorAsig.set('Elige a quién asignar'); return; }
    this.asignando.set(true);
    this.errorAsig.set('');
    this.asigApi.crear({ id_contrato: c.id_contrato, asignado_a: para, nota: this.asigNota().trim() || null }).subscribe({
      next: () => {
        this.asignando.set(false);
        this.asigQuien.set('');
        this.asigNota.set('');
        this.cargarAsignacionesContrato(c.id_contrato);
        this.cargar();
      },
      error: (e: any) => {
        this.asignando.set(false);
        this.errorAsig.set(typeof e?.error?.detail === 'string' ? e.error.detail : 'No se pudo asignar');
      },
    });
  }

  nombreEstado(e: EstadoAsig): string { return ESTADOS_ASIG[e] ?? e; }

  puedeEditar(paraId: number): boolean {
    return this.auth.esAdmin() || paraId === this.auth.usuario()?.id;
  }
  puedeQuitar(porId: number, paraId: number): boolean {
    const yo = this.auth.usuario()?.id;
    return this.auth.esAdmin() || porId === yo || paraId === yo;
  }

  cambiarEstado(id: number, estado: EstadoAsig): void {
    this.asigApi.cambiarEstado(id, estado).subscribe({
      next: () => {
        this.items.update((l) => l.map((x) => (x.id === id ? { ...x, estado } : x)));
        this.asigsContrato.update((l) => l.map((x) => (x.id === id ? { ...x, estado } : x)));
        this.refrescarConteos();
      },
      error: (e: HttpErrorResponse) => this.error.set(typeof e.error?.detail === 'string' ? e.error.detail : 'No se pudo cambiar'),
    });
  }

  quitar(id: number, codigo: string): void {
    if (!confirm(`¿Quitar la asignación de ${codigo}?`)) return;
    this.asigApi.quitar(id).subscribe({
      next: () => {
        this.items.update((l) => l.filter((x) => x.id !== id));
        this.asigsContrato.update((l) => l.filter((x) => x.id !== id));
        this.refrescarConteos();
      },
      error: (e: HttpErrorResponse) => this.error.set(typeof e.error?.detail === 'string' ? e.error.detail : 'No se pudo quitar'),
    });
  }

  // ---- Textos de la fila de asignación en la card ----
  asgQuien(a: Asignacion): { id: number; nombre: string } {
    return this.ambito() === 'mias'
      ? { id: a.por_id, nombre: a.por_nombre }
      : { id: a.para_id, nombre: a.para_nombre };
  }
  asgTitulo(a: Asignacion): string {
    if (this.ambito() === 'mias') {
      return a.por_id === a.para_id ? 'Auto-asignada' : 'Asignada por ' + this.primerNombre(a.por_nombre);
    }
    return 'Para ' + this.primerNombre(a.para_nombre);
  }
  asgSub(a: Asignacion): string {
    if (this.ambito() === 'mias') return this.hace(a.creado_en);
    const por = a.por_id === a.para_id ? 'auto-asignada' : 'por ' + this.primerNombre(a.por_nombre);
    return `${por} · ${this.hace(a.creado_en)}`;
  }


    // ---- Copiar código ----
  async copiar(texto: string, ev: Event): Promise<void> {
    ev.stopPropagation();
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = texto;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch { /* sin permiso */ }
      ta.remove();
    }
    this.copiado.set(texto);
    if (this.copiadoT) clearTimeout(this.copiadoT);
    this.copiadoT = setTimeout(() => this.copiado.set(''), 1600);
  }

  progreso(idEstado: number, iniCot: string | null | undefined, finCot: string | null | undefined): number {
    const ini = this.parse(iniCot);
    const fin = this.parse(finCot);
    if (!ini || !fin || idEstado !== 2) return 0;
    const total = fin.getTime() - ini.getTime();
    if (total <= 0) return 100;
    return Math.min(100, Math.max(0, ((Date.now() - ini.getTime()) / total) * 100));
  }

  // ---- Seguir ----
  toggleSeguir(a: Asignacion): void {
    const on = this.siguiendo().has(a.id_contrato);
    this.http.put(`${API}/menor/marcas/${a.id_contrato}`, { tipo: on ? '' : 'seguimiento' }).subscribe({
      next: () => this.siguiendo.update((s) => {
        const n = new Set(s);
        if (on) n.delete(a.id_contrato); else n.add(a.id_contrato);
        return n;
      }),
      error: () => this.error.set('No se pudo guardar el cambio.'),
    });
  }

  // ---- Asignar desde la card ----
  abrirAsignar(a: Asignacion): void {
    this.errorAsig.set('');
    this.asignarA.set(a);
    if (!this.equipo().length) {
      this.asigApi.equipo().subscribe({ next: (e) => this.equipo.set(e), error: () => this.errorAsig.set('No se pudo cargar el equipo') });
    }
  }

  asignarRapido(a: Asignacion, para: number | undefined): void {
    if (!para || this.asignando()) return;
    this.asignando.set(true);
    this.asigApi.crear({ id_contrato: a.id_contrato, asignado_a: para, nota: null }).subscribe({
      next: () => { this.asignando.set(false); this.asignarA.set(null); this.cargar(); },
      error: (e: any) => {
        this.asignando.set(false);
        this.errorAsig.set(typeof e?.error?.detail === 'string' ? e.error.detail : 'No se pudo asignar');
      },
    });
  }

  // ---- Palabra clave ----
  cargarFiltros(): void {
    if (this.auth.esSuperadmin()) return;
    this.http.get<FiltroMenor[]>(`${API}/menor/filtros`).subscribe({
      next: (l) => this.filtros.set(l),
      error: () => undefined,
    });
  }

  palabrasDe(texto: string | null | undefined): string[] {
    const omitir = ['adquisicion', 'adquisición', 'contratacion', 'contratación', 'servicio', 'para', 'gerencia', 'regional', 'marco'];
    const lista = (texto ?? '').toLowerCase().match(/[a-záéíóúñü]{4,}/g) ?? [];
    return [...new Set(lista)].filter((p) => !omitir.includes(p)).slice(0, 14);
  }

  guardarPalabra(): void {
    const p = this.palabra().trim();
    const destino = this.lineaDest();
    const f = this.filtros().find((x) => String(x.id) === destino);
    const nombre = this.lineaNueva().trim();
    if (p.length < 2 || !destino || (destino === 'nueva' && nombre.length < 2)) {
      this.msgPalabra.set('Completa la palabra y la línea.');
      return;
    }
    if (f && f.incluir.length >= 30) { this.msgPalabra.set('Esa línea ya tiene 30 palabras.'); return; }
    const req = f
      ? this.http.put(`${API}/menor/filtros/${f.id}`, {
          nombre: f.nombre, incluir: [...new Set([...f.incluir, p])], excluir: f.excluir,
          objeto: f.objeto, compartido: f.compartido === 1,
        })
      : this.http.post(`${API}/menor/filtros`, { nombre, incluir: [p], excluir: [], objeto: '', compartido: true });
    req.subscribe({
      next: () => {
        this.msgPalabra.set(`"${p}" guardada en ${f ? f.nombre : nombre}.`);
        this.palabra.set('');
        this.lineaNueva.set('');
        this.cargarFiltros();
      },
      error: () => this.msgPalabra.set('No se pudo guardar.'),
    });
  }


  // ---- Archivos y visor ----
  archivoNombre(a: any): string { return a?.nombre ?? 'archivo.pdf'; }

  private archivoUrl(a: any): string {
    const t = encodeURIComponent(this.auth.token() ?? '');
    return `${API}/archivo/${a?.idContratoArchivo}?nombre=${encodeURIComponent(this.archivoNombre(a))}&token=${t}`;
  }

  private tipoArchivo(nombre: string): TipoVisor {
    const ext = nombre.split('.').pop()?.toLowerCase() ?? '';
    if (ext === 'pdf') return 'pdf';
    if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return 'imagen';
    if (ext === 'docx' || ext === 'doc') return 'docx';
    return 'otro';
  }

  private esMovil(): boolean {
    return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform));
  }

  readonly conChat = signal<boolean>(false);

  abrirArchivo(a: any, conIA = false): void {
    const nombre = this.archivoNombre(a);
    const url = this.archivoUrl(a);
    const tipo = this.tipoArchivo(nombre);
    if (tipo === 'otro') { window.location.href = url; return; }          // Excel, etc.: descarga
    if (tipo === 'pdf' && this.esMovil() && !conIA) { window.open(url, '_blank'); return; }
    this.conChat.set(conIA);
    this.visor.set({ nombre, url, tipo, id: a?.idContratoArchivo });
  }

  /** Oculta el loader del visor, pero nunca antes de 0,7 s para que se alcance a ver */
  finCargaVisor(): void {
    const falta = Math.max(0, 700 - (Date.now() - this.visorT0));
    setTimeout(() => this.visorCargando.set(false), falta);
  }

  cerrarVisor(): void {
    this.visorCargando.set(false);
    this.visor.set(null);
  }

  // ---- Helpers de presentación (los mismos de Contrataciones) ----
  primerNombre(n: string | null | undefined): string {
    return (n ?? '').trim().split(/\s+/)[0] || '—';
  }

  iniciales(nombre: string | null | undefined): string {
    const p = (nombre ?? '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return '?';
    return (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  tono(id: number): number { return Math.abs(Number(id) || 0) % 5; }
  tipoLabel(objeto: string | null | undefined): string { return objeto || 'Sin tipo'; }

  /** Estado de una etapa del cronograma según sus fechas */
  estadoEtapa(e: any): 'hecha' | 'actual' | 'pendiente' {
    const ahora = new Date();
    const ini = this.parse(e?.inicio);
    const fin = this.parse(e?.fin);
    if (fin && fin < ahora) return 'hecha';
    if (ini && ini <= ahora) return 'actual';
    return 'pendiente';
  }

  private parse(s: string | null | undefined): Date | null {
    if (!s) return null;
    const d = new Date(s.includes('T') ? s : s.replace(' ', 'T'));
    return isNaN(d.getTime()) ? null : d;
  }

  fecha(s: string | null | undefined): string {
    const d = this.parse(s);
    if (!d) return s || '—';
    return d.toLocaleString('es-PE', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  /** Parte la fecha en día/mes y hora: { dia: '04 dic', hora: '11:04 a. m.' } */
  fechaPartes(s: string | null | undefined): { dia: string; hora: string } {
    if (!s) return { dia: '—', hora: '' };
    const d = new Date(s.includes('T') ? s : s.replace(' ', 'T'));
    if (isNaN(d.getTime())) return { dia: s, hora: '' };
    const dia = d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' }).replace('.', '');
    const hora = d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
    return { dia, hora };
  }

  /** Tiempo que falta para que inicie: "2 d 3 h", "5 h 12 min", "12 min" */
  inicioEn(s: string | null | undefined): string {
    if (!s) return '—';
    const d = this.parse(s);
    if (!d) return '—';
    const min = Math.floor((d.getTime() - Date.now()) / 60000);
    if (min <= 0) return 'Ahora';
    const dias = Math.floor(min / 1440);
    const horas = Math.floor((min % 1440) / 60);
    const mins = min % 60;
    if (dias > 0) return horas ? `${dias} d ${horas} h` : `${dias} d`;
    if (horas > 0) return mins ? `${horas} h ${mins} min` : `${horas} h`;
    return `${mins} min`;
  }

  // ---- "Publicado hace..." (se actualiza cada minuto) ----
  private readonly ahora = signal(Date.now());
  private readonly reloj = interval(60_000)
    .pipe(takeUntilDestroyed())
    .subscribe(() => this.ahora.set(Date.now()));

  hace(s: string | null | undefined): string {
    if (!s) return '—';
    const t = new Date(s.includes('T') ? s : s.replace(' ', 'T')).getTime();
    if (isNaN(t)) return '—';
    const min = Math.max(0, Math.floor((this.ahora() - t) / 60_000));
    if (min < 1) return 'hace un momento';
    if (min < 60) return `hace ${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) {
      const resto = min % 60;
      return `hace ${h} ${h === 1 ? 'hora' : 'horas'}${resto ? ` ${resto} min` : ''}`;
    }
    const d = Math.floor(h / 24);
    const resto = h % 24;
    return `hace ${d} ${d === 1 ? 'día' : 'días'}${resto ? ` ${resto} h` : ''}`;
  }

  /** ¿Se puede cotizar ahora? (vigente y dentro de la ventana de cotización) */
  disponible(idEstado: number, iniCot: string | null | undefined, finCot: string | null | undefined): boolean {
    if (idEstado !== 2) return false;
    const ini = this.parse(iniCot);
    const fin = this.parse(finCot);
    const ahora = new Date();
    if (ini && ini > ahora) return false;
    if (fin && fin < ahora) return false;
    return true;
  }

  est(idEstado: number, estado: string, iniCot: string | null | undefined, finCot: string | null | undefined): Est {
    if (idEstado !== 2) return { tipo: 'off', label: 'Estado', valor: estado };
    const ahora = new Date();
    const ini = this.parse(iniCot);
    const fin = this.parse(finCot);
    if (ini && ini > ahora) return { tipo: 'warn', label: 'Inicia', valor: this.fecha(iniCot) };
    if (!fin) return { tipo: 'ok', label: 'Estado', valor: estado };
    const ms = fin.getTime() - ahora.getTime();
    if (ms <= 0) return { tipo: 'danger', label: 'Estado', valor: 'Vencido' };
    const horas = Math.floor(ms / 3_600_000);
    const dias = Math.floor(horas / 24);
    if (dias >= 1) {
      return { tipo: dias <= 2 ? 'warn' : 'ok', label: 'Quedan', valor: `${dias} ${dias === 1 ? 'día' : 'días'}` };
    }
    return {
      tipo: 'danger',
      label: 'Quedan',
      valor: horas >= 1 ? `${horas} h` : `${Math.max(1, Math.floor(ms / 60_000))} min`,
    };
  }
}