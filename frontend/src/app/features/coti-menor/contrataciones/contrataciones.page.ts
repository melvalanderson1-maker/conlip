import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Subject, catchError, interval, of, switchMap, tap } from 'rxjs';
import { API, ApiService, Contrato, Lista, Sesion, Stats } from '../../../core/api';
import { IconComponent } from '../../../shared/icon.component';

import { MenorToastComponent } from './menor-toast.component';

import { IaChatComponent } from '../../../shared/ia-chat/ia-chat.component';

import { CotizarModalComponent } from '../cotizar/cotizar-modal.component';

import { ActivatedRoute } from '@angular/router';
import { AuthService } from '../../../core/auth.service';
import { TiempoRealService } from '../../../core/tiempo-real.service';

import { VisorDocComponent, vistaWordAntiguo } from '../../../shared/visor-doc/visor-doc.component';


import { NgTemplateOutlet } from '@angular/common';

import {
  AsigContrato, AsignacionesService, ESTADOS_ASIG, EstadoAsig, Miembro,
} from '../asignaciones/asignaciones.service';

type TipoVisor = 'pdf' | 'imagen' | 'docx' | 'otro';
interface Visor { nombre: string; url: string; tipo: TipoVisor; id?: string | number; }
interface Est { tipo: 'ok' | 'warn' | 'danger' | 'off'; label: string; valor: string; }
interface Chip { label: string; value: string; }

interface FiltroMenor {
  id: number; nombre: string; incluir: string[]; excluir: string[];
  objeto: string; compartido: number; autor: string; es_mio: boolean; conteo: number;
}
interface Previa { vigentes: number; total: number; ejemplos: string[]; }
interface Fuentes { cotizaciones: number; adjudicaciones: number; }

interface SyncEstado {
  estado: 'inactivo' | 'corriendo' | 'ok' | 'error';
  fase: string; mensaje: string; pct: number; encontradas: number; nuevas: number;
}

const PAGE_SIZE = 24;

@Component({
  selector: 'app-menor',
  standalone: true,
  imports: [
    NgTemplateOutlet,
    IconComponent,
    MenorToastComponent,
    IaChatComponent,
    CotizarModalComponent,
    VisorDocComponent,
  ],
  templateUrl: './contrataciones.page.html',
  styleUrl: './contrataciones.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class ContratacionesPage {
  private readonly api: ApiService = inject(ApiService);
  private readonly sanitizer: DomSanitizer = inject(DomSanitizer);
readonly auth: AuthService = inject(AuthService);
  private readonly asigApi: AsignacionesService = inject(AsignacionesService);
  private readonly route: ActivatedRoute = inject(ActivatedRoute);
  private readonly rt: TiempoRealService = inject(TiempoRealService);
  private readonly http: HttpClient = inject(HttpClient);
  readonly sync = signal<SyncEstado | null>(null);
  readonly sincronizando = computed<boolean>(() => this.sync()?.estado === 'corriendo');
  private syncTimer: ReturnType<typeof setTimeout> | null = null;

  // ---- Filtros ----
  readonly tipos: { label: string; value: string }[] = [
    { label: 'Todos', value: '' },
    { label: 'Bienes', value: 'Bien' },
    { label: 'Servicios', value: 'Servicio' },
    { label: 'Obras', value: 'Obra' },
    { label: 'Consultoría', value: 'Consult' },
  ];
  private readonly q = signal<string>('');
  readonly estado = signal<string>('2');
  readonly estados: { label: string; value: string }[] = [
    { label: 'Vigentes', value: '2' },
    { label: 'En evaluación', value: '3' },
    { label: 'Culminados', value: '4' },
    { label: 'Todos', value: '' },
  ];
  private readonly relevante = signal<boolean>(false);
  readonly objeto = signal<string>('');
  readonly cotFiltro = signal<string>('');      // '' | 'borrador' | 'enviada'
  readonly soloMias = signal<boolean>(false);
  readonly filtros = signal<FiltroMenor[]>([]);
  readonly filtroSel = signal<number>(0);        // 0 = ninguna · -1 = todas mis líneas · id = una
  readonly modalLinea = signal<boolean>(false);
  readonly editId = signal<number>(0);
  readonly nfNombre = signal<string>('');
  readonly nfInc = signal<string[]>([]);
  readonly nfExc = signal<string[]>([]);
  readonly nfObjeto = signal<string>('');
  readonly nfCompartido = signal<boolean>(true);
  readonly nfError = signal<string>('');
  readonly nfGuardando = signal<boolean>(false);
  readonly previa = signal<Previa | null>(null);
  readonly previaCargando = signal<boolean>(false);
  readonly sugeridos = signal<string[]>([]);
  readonly sugFuentes = signal<Fuentes | null>(null);
  readonly sugCargando = signal<boolean>(false);
  readonly sugDisponibles = computed<string[]>(() => this.sugeridos().filter(s => !this.nfInc().includes(s)));
  private previaTimer: ReturnType<typeof setTimeout> | null = null;
  readonly resultado = signal<string>('');
  readonly resultados: { label: string; value: string }[] = [
    { label: 'Todos los resultados', value: '' },
    { label: 'Adjudicados', value: 'ADJUDICADO' },
    { label: 'Desiertos', value: 'DESIERTO' },
  ];
  
  // ---- Vista (cuadrícula / tabla) ----
  readonly vista = signal<'grid' | 'tabla'>(
    typeof localStorage !== 'undefined' && localStorage.getItem('menor_vista') === 'tabla' ? 'tabla' : 'grid',
  );
  setVista(v: 'grid' | 'tabla'): void {
    this.vista.set(v);
    try { localStorage.setItem('menor_vista', v); } catch { /* sin storage */ }
  }

  // ---- Estado ----
  readonly lista = signal<Lista | null>(null);
  readonly stats = signal<Stats | null>(null);
  readonly page = signal<number>(1);
  readonly loading = signal<boolean>(false);
  readonly error = signal<string>('');
  readonly sel = signal<Contrato | null>(null);
  readonly cotizando = signal<Contrato | null>(null);
  readonly visor = signal<Visor | null>(null);
  readonly sesion = signal<Sesion | null>(null);
  readonly iniciandoSesion = signal<boolean>(false);
  readonly errorSesion = signal<string>('');
  readonly visorCargando = signal<boolean>(false);
    private visorT0 = 0;
  readonly descargando = signal<string>('');

    /** Cantidad de archivos por contrato, guardada al abrir el detalle (así el card no vuelve a "—") */
  readonly conteoArch = signal<Partial<Record<number, number>>>({});
  /** Ítem de la tabla expandido (descripción completa) */
  readonly itemAbierto = signal<number | null>(null);
  toggleItem(n: number): void { this.itemAbierto.set(this.itemAbierto() === n ? null : n); }

  // ---- Asignación del contrato abierto ----
  readonly equipo = signal<Miembro[]>([]);
  readonly asigsContrato = signal<AsigContrato[]>([]);
  readonly asigQuien = signal<string>('');
  readonly asigNota = signal<string>('');
  readonly asignando = signal<boolean>(false);
  readonly errorAsig = signal<string>('');

  readonly filtrosActivos = computed<{ k: string; label: string; valor: string }[]>(() => {
    const f: { k: string; label: string; valor: string }[] = [];
    if (this.estado() !== '') f.push({ k: 'estado', label: 'Estado', valor: this.estados.find(e => e.value === this.estado())?.label ?? '' });
    if (this.resultado()) f.push({ k: 'resultado', label: 'Resultado', valor: this.resultados.find(r => r.value === this.resultado())?.label ?? '' });
    if (this.objeto()) f.push({ k: 'objeto', label: 'Tipo', valor: this.tipos.find(t => t.value === this.objeto())?.label ?? '' });
    if (this.cotFiltro()) f.push({ k: 'cot', label: 'Cotización', valor: this.cotFiltro() === 'borrador' ? 'Borradores' : 'Cotizadas' });
    if (this.cotFiltro() && this.soloMias()) f.push({ k: 'mias', label: 'Autor', valor: 'Solo mías' });
    if (this.filtroSel()) f.push({ k: 'plantilla', label: 'Línea', valor: this.filtroSel() === -1 ? 'Todas mis líneas' : (this.filtros().find(x => x.id === this.filtroSel())?.nombre ?? '') });
    return f;
  });

  readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil((this.lista()?.total ?? 0) / PAGE_SIZE)));

  readonly statsList = computed<Chip[]>(() => {
    const s = this.stats();
    if (!s) return [];
    const fmt = (n: number): string => n.toLocaleString('es-PE');
    return [
      { label: 'Total', value: fmt(s.total) },
      { label: 'Mis categorías', value: fmt(s.relevantes) },
      { label: 'Vigentes', value: fmt(s.por_estado['2'] ?? 0) },
      { label: 'En evaluación', value: fmt(s.por_estado['3'] ?? 0) },
    ];
  });

  /** Estado del asistente IA dentro del visor */
  readonly chatAbierto = signal<boolean>(false);
  readonly conChat = signal<boolean>(false);
  readonly docxHost = viewChild<ElementRef<HTMLElement>>('docxHost');
  readonly docxError = signal<boolean>(false);
  readonly vistaMovil = signal<'doc' | 'chat'>('doc');
  readonly visorPagina = signal<string>('');
  readonly chatCtx = computed<{ idContrato: number; idArchivo: number; nombre: string } | null>(() => {
    const v = this.visor(); const s = this.sel();
    return v?.id && s ? { idContrato: s.id_contrato, idArchivo: Number(v.id), nombre: v.nombre } : null;
  });

  readonly visorUrl = computed<SafeResourceUrl | null>(() => {
    const v = this.visor();
    if (!v || v.tipo !== 'pdf') return null;
    const frag = this.visorPagina();
    return this.sanitizer.bypassSecurityTrustResourceUrl(frag ? `${v.url}#${frag}` : v.url);
  });

  // Cada llamada cancela la anterior (evita que resultados viejos pisen a los nuevos)
  private readonly load$ = new Subject<void>();

constructor() {
    // Si llegas desde "Mis asignaciones" (?abrir=ID), se abre el detalle directamente
    const abrirId = Number(this.route.snapshot.queryParamMap.get('abrir'));
    if (abrirId > 0) {
          const previa = (history.state?.['contrato'] ?? null) as Partial<Contrato> | null;
          const base = previa?.id_contrato === abrirId ? previa : {};
          this.abrir({ ...base, id_contrato: abrirId } as Contrato);
        }

    // Tiempo real: si cambian las asignaciones del contrato abierto, se refrescan solas
    this.rt.eventos.pipe(takeUntilDestroyed()).subscribe(() => {
      const s = this.sel();
      if (s) this.cargarAsignacionesContrato(s.id_contrato);
    });
    this.api.stats().subscribe({
      next: (s: Stats) => this.stats.set(s),
      error: () => {},
    });

    this.load$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set('');
        }),
        switchMap(() =>
          this.api.contratos(this.params()).pipe(
            catchError(() => {
              this.error.set('No se pudo conectar con el servidor. Verifica que el backend esté activo.');
              return of<Lista | null>(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((res: Lista | null) => {
        this.loading.set(false);
        if (res) this.lista.set(res);
      });

    // Bloquea el scroll del fondo mientras haya drawer o modal abierto
    effect(() => {
      document.body.style.overflow = this.sel() || this.visor() || this.cotizando() || this.modalLinea() ? 'hidden' : '';
    });

        // Word: se dibuja dentro del visor (en el navegador, sin cargar al servidor)
    effect(() => {
      const v = this.visor();
      const host = this.docxHost();
      if (!v || v.tipo !== 'docx' || !host) return;
      untracked(() => { void this.pintarDocx(v, host.nativeElement); });
    });

// Refresca la lista y las estadísticas cada 5 minutos
    interval(5 * 60 * 1000)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.load$.next();
        this.api.stats().subscribe({ next: (s: Stats) => this.stats.set(s), error: () => {} });
      });

    this.retomarSync();
    this.cargarFiltros();

    // Estado de la sesión SEACE: al abrir y cada 30 s
    this.cargarSesion();
    interval(30_000).pipe(takeUntilDestroyed()).subscribe(() => this.cargarSesion());

    this.load$.next();
    this.cargarConteos();
  }

  private params(): Record<string, string | number | boolean> {
    const p: Record<string, string | number | boolean> = {
      page: this.page(),
      page_size: PAGE_SIZE,
    };
    if (this.q().trim()) p['q'] = this.q().trim();
    if (this.estado() !== '') p['estado'] = this.estado();
    if (this.objeto()) p['objeto'] = this.objeto();
    if (this.relevante()) p['relevante'] = true;
    if (this.bandeja()) p['bandeja'] = this.bandeja();
    if (this.resultado()) p['resultado'] = this.resultado();
    if (this.filtroSel()) p['filtro_id'] = this.filtroSel();
    if (this.cotFiltro()) {
      p['cot'] = this.cotFiltro();
      if (this.soloMias()) p['mias'] = true;
    }
    return p;
  }

  recargar(resetPage = true): void {
    if (resetPage) this.page.set(1);

    // Actualizar listado de contrataciones
    this.load$.next();

    // Actualizar estadísticas y contadores de bandejas
    this.api.stats().subscribe({
      next: (s: Stats) => this.stats.set(s),
      error: () => {},
    });
    this.cargarConteos();
  }

  // ---- Acciones de filtros ----
  buscar(texto: string): void { this.q.set(texto); this.recargar(); }
  setEstado(v: string): void {
    this.estado.set(v);
    if (v !== '4') this.resultado.set('');   // el resultado solo aplica a culminados
    this.recargar();
  }
  setResultado(v: string): void { this.resultado.set(v); this.recargar(); }
  setRelevante(v: boolean): void { this.relevante.set(v); this.recargar(); }
  setObjeto(v: string): void { this.objeto.set(v); this.recargar(); }
  setCotFiltro(v: string): void {
    this.cotFiltro.set(v);
    if (!v) this.soloMias.set(false);
    this.recargar();
  }
  setSoloMias(v: boolean): void { this.soloMias.set(v); this.recargar(); }

  quitarFiltro(k: string): void {
    switch (k) {
      case 'estado': this.estado.set(''); break;
      case 'resultado': this.resultado.set(''); break;
      case 'objeto': this.objeto.set(''); break;
      case 'cot': this.cotFiltro.set(''); this.soloMias.set(false); break;
      case 'mias': this.soloMias.set(false); break;
      case 'plantilla': this.filtroSel.set(0); break;
    }
    this.recargar();
  }

  limpiarFiltros(): void {
    this.estado.set('');
    this.resultado.set('');
    this.objeto.set('');
    this.filtroSel.set(0);
    this.cotFiltro.set('');
    this.soloMias.set(false);
    this.recargar();
  }


  // ---- Líneas de negocio ----
  cargarFiltros(): void {
    if (this.auth.esSuperadmin()) return;
    this.http.get<FiltroMenor[]>(`${API}/menor/filtros`).subscribe({
      next: (l) => this.filtros.set(l),
      error: () => undefined,
    });
  }

  setPlantilla(id: number): void {
    this.filtroSel.set(this.filtroSel() === id ? 0 : id);
    this.recargar();
  }

  abrirLinea(f?: FiltroMenor, desdeHistorial = false): void {
    this.editId.set(f?.id ?? 0);
    this.nfNombre.set(f?.nombre ?? (desdeHistorial ? 'Mi rubro' : ''));
    this.nfInc.set(f ? [...f.incluir] : []);
    this.nfExc.set(f ? [...f.excluir] : []);
    this.nfObjeto.set(f?.objeto ?? '');
    this.nfCompartido.set(f ? f.compartido === 1 : true);
    this.nfError.set('');
    this.previa.set(null);
    this.modalLinea.set(true);
    this.cargarSugeridos(desdeHistorial);
    this.pedirPrevia();
  }

  cerrarLinea(): void { this.modalLinea.set(false); }

  private cargarSugeridos(autoLlenar: boolean): void {
    this.sugCargando.set(true);
    this.http.get<{ terminos: string[]; fuentes: Fuentes }>(`${API}/menor/filtros/sugerir`).subscribe({
      next: (r) => {
        this.sugeridos.set(r.terminos);
        this.sugFuentes.set(r.fuentes);
        this.sugCargando.set(false);
        if (autoLlenar && !this.nfInc().length) { this.nfInc.set(r.terminos.slice(0, 6)); this.pedirPrevia(); }
      },
      error: () => { this.sugCargando.set(false); },
    });
  }

  agregarTermino(lista: 'inc' | 'exc', raw: string): void {
    const nuevos = raw.split(',').map(x => x.trim()).filter(x => x.length >= 2);
    if (!nuevos.length) return;
    const sig = lista === 'inc' ? this.nfInc : this.nfExc;
    const vistos = new Set(sig().map(x => x.toLowerCase()));
    const add = nuevos.filter(x => !vistos.has(x.toLowerCase()));
    sig.set([...sig(), ...add].slice(0, 30));
    this.pedirPrevia();
  }

  teclaTermino(ev: KeyboardEvent, lista: 'inc' | 'exc'): void {
    const el = ev.target as HTMLInputElement;
    if (ev.key === 'Enter' || ev.key === ',') {
      ev.preventDefault();
      this.agregarTermino(lista, el.value);
      el.value = '';
    } else if (ev.key === 'Backspace' && !el.value) {
      this.quitarTermino(lista, (lista === 'inc' ? this.nfInc() : this.nfExc()).length - 1);
    }
  }

  quitarTermino(lista: 'inc' | 'exc', i: number): void {
    const sig = lista === 'inc' ? this.nfInc : this.nfExc;
    sig.set(sig().filter((_, k) => k !== i));
    this.pedirPrevia();
  }

  setObjetoLinea(v: string): void { this.nfObjeto.set(v); this.pedirPrevia(); }

  /** Vista previa en vivo, con 350 ms de espera para no saturar al servidor */
  pedirPrevia(): void {
    if (this.previaTimer) clearTimeout(this.previaTimer);
    if (!this.nfInc().length && !this.nfObjeto()) { this.previa.set(null); this.previaCargando.set(false); return; }
    this.previaCargando.set(true);
    this.previaTimer = setTimeout(() => {
      this.http.post<Previa>(`${API}/menor/filtros/previa`, {
        incluir: this.nfInc(), excluir: this.nfExc(), objeto: this.nfObjeto(),
      }).subscribe({
        next: (p) => { this.previa.set(p); this.previaCargando.set(false); },
        error: () => this.previaCargando.set(false),
      });
    }, 350);
  }

  guardarLinea(): void {
    if (this.nfGuardando()) return;
    this.nfGuardando.set(true);
    this.nfError.set('');
    const body = {
      nombre: this.nfNombre().trim(), incluir: this.nfInc(), excluir: this.nfExc(),
      objeto: this.nfObjeto(), compartido: this.nfCompartido(),
    };
    const id = this.editId();
    const req = id
      ? this.http.put<{ id: number }>(`${API}/menor/filtros/${id}`, body)
      : this.http.post<{ id: number }>(`${API}/menor/filtros`, body);
    req.subscribe({
      next: (r) => {
        this.nfGuardando.set(false);
        this.modalLinea.set(false);
        this.cargarFiltros();
        this.filtroSel.set(r.id);
        this.recargar();
      },
      error: (e: any) => {
        this.nfGuardando.set(false);
        const d = e?.error?.detail;
        this.nfError.set(typeof d === 'string' ? d : 'Revisa el nombre y las palabras clave.');
      },
    });
  }

  borrarFiltro(f: FiltroMenor): void {
    if (!confirm(`¿Borrar la línea "${f.nombre}"?`)) return;
    this.http.delete(`${API}/menor/filtros/${f.id}`).subscribe({
      next: () => {
        if (this.filtroSel() === f.id) { this.filtroSel.set(0); this.recargar(); }
        this.cargarFiltros();
      },
      error: () => this.error.set('No se pudo borrar la línea.'),
    });
  }


    // ---- Copiar código ----
  readonly copiado = signal<string>('');
  private copiadoT: ReturnType<typeof setTimeout> | null = null;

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

  /** % de la ventana de cotización que ya pasó (0-100) */
  progreso(c: Contrato): number {
    const ini = this.parse(c.fec_ini_cot);
    const fin = this.parse(c.fec_fin_cot);
    if (!ini || !fin || c.id_estado !== 2) return 0;
    const total = fin.getTime() - ini.getTime();
    if (total <= 0) return 100;
    return Math.min(100, Math.max(0, ((Date.now() - ini.getTime()) / total) * 100));
  }

  /** Texto corto para la columna "Restante" de la tabla (siempre 1 línea) */
  restante(c: Contrato): string {
    if (c.id_estado !== 2) return '—';
    const e = this.est(c);
    return e.label === 'Inicia' ? 'En ' + this.inicioEn(c.fec_ini_cot) : e.valor;
  }

  primerNombre(n: string | null | undefined): string {
    return (n ?? '').trim().split(/\s+/)[0] || '—';
  }

  /** Color estable por persona (0-4) a partir del nombre */
  tonoNombre(n: string | null | undefined): number {
    let h = 0;
    for (const ch of (n ?? '')) h += ch.charCodeAt(0);
    return h % 5;
  }

  sincronizar(completa = false): void {
    if (this.sincronizando()) return;
    this.http.post<SyncEstado>(`${API}/cotizar/sincronizar${completa ? '?completa=true' : ''}`, {}).subscribe({
      next: (s) => { this.sync.set(s); this.vigilarSync(); },
      error: (e: any) => this.sync.set({
        estado: 'error', fase: 'error', pct: 0, encontradas: 0, nuevas: 0,
        mensaje: typeof e?.error?.detail === 'string' ? e.error.detail : 'No se pudo iniciar la sincronización.',
      }),
    });
  }

  /** Consulta el avance cada segundo mientras el hilo del servidor trabaja */
  private vigilarSync(): void {
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.http.get<SyncEstado>(`${API}/cotizar/sincronizar/estado`).subscribe({
        next: (s) => {
          this.sync.set(s);
          if (s.estado === 'corriendo') { this.vigilarSync(); return; }
          this.recargar(false);
          if (s.estado === 'ok') setTimeout(() => { if (this.sync()?.estado === 'ok') this.sync.set(null); }, 10000);
        },
        error: () => this.vigilarSync(),
      });
    }, 1000);
  }

  /** Si recargaste la página con una sincronización en curso, retoma el panel */
  private retomarSync(): void {
    this.http.get<SyncEstado>(`${API}/cotizar/sincronizar/estado`).subscribe({
      next: (s) => { if (s.estado === 'corriendo') { this.sync.set(s); this.vigilarSync(); } },
      error: () => undefined,
    });
  }

  cerrarSync(): void { this.sync.set(null); }
  /** Al cerrar el modal de cotizar se refresca la lista para ver el estado nuevo */
  cerrarCotizar(): void { this.cotizando.set(null); this.recargar(false); }

  ir(delta: number): void {
    const nueva = this.page() + delta;
    if (nueva < 1 || nueva > this.totalPages()) return;
    this.page.set(nueva);
    this.recargar(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---- Bandejas y marcas (por usuario) ----
  readonly bandeja = signal<'' | 'seguimiento' | 'descartado'>('');

  readonly cntBandeja = signal<{ seguimiento: number; descartado: number }>({ seguimiento: 0, descartado: 0 });
  readonly cntOportunidades = computed<number>(() => this.stats()?.por_estado['2'] ?? 0);

  private cargarConteos(): void {
    for (const b of ['seguimiento', 'descartado'] as const) {
      this.api.contratos({ page: 1, page_size: 1, bandeja: b }).subscribe({
        next: (r: Lista) => this.cntBandeja.update(c => ({ ...c, [b]: r.total })),
        error: () => undefined,
      });
    }
  }
  readonly aviso = signal<{ id: number; texto: string; previa: string } | null>(null);
  private avisoTimer: ReturnType<typeof setTimeout> | null = null;

  marcaDe(c: Contrato): string { return (c as Contrato & { marca?: string }).marca ?? ''; }

  setBandeja(b: '' | 'seguimiento' | 'descartado'): void {
    this.bandeja.set(b);
    this.estado.set(b ? '' : '2');   // en seguimiento y descartadas se ven todos los estados
    this.resultado.set('');
    this.recargar();
  }

  marcar(id: number, tipo: string, previa: string): void {
    this.http.put(`${API}/menor/marcas/${id}`, { tipo }).subscribe({
      next: () => {
        const texto = tipo === 'descartado' ? 'Descartada solo para ti'
          : tipo === 'seguimiento' ? 'Agregada a En seguimiento' : 'Marca quitada';
        this.aviso.set({ id, texto, previa });
        if (this.avisoTimer) clearTimeout(this.avisoTimer);
        this.avisoTimer = setTimeout(() => this.aviso.set(null), 6000);
        this.recargar(false);
      },
      error: () => this.error.set('No se pudo guardar el cambio.'),
    });
  }

  deshacer(): void {
    const a = this.aviso();
    if (!a) return;
    this.marcar(a.id, a.previa, '');
    this.aviso.set(null);
  }

  // ---- Asignar desde la lista ----
  readonly asignarA = signal<Contrato | null>(null);

  abrirAsignar(c: Contrato): void {
    this.errorAsig.set('');
    this.asignarA.set(c);
    if (!this.equipo().length) {
      this.asigApi.equipo().subscribe({ next: (e) => this.equipo.set(e), error: () => this.errorAsig.set('No se pudo cargar el equipo') });
    }
  }

  asignarRapido(c: Contrato, para: number | undefined): void {
    if (!para || this.asignando()) return;
    this.asignando.set(true);
    this.asigApi.crear({ id_contrato: c.id_contrato, asignado_a: para, nota: null }).subscribe({
      next: () => { this.asignando.set(false); this.asignarA.set(null); this.recargar(false); },
      error: (e: any) => {
        this.asignando.set(false);
        this.asignarA.set(c);
        this.errorAsig.set(typeof e?.error?.detail === 'string' ? e.error.detail : 'No se pudo asignar');
      },
    });
  }

  // ---- Palabra clave desde el detalle ----
  readonly palabra = signal<string>('');
  readonly lineaDest = signal<string>('');
  readonly lineaNueva = signal<string>('');
  readonly msgPalabra = signal<string>('');

  palabrasDe(texto: string | null | undefined): string[] {
    const omitir = ['adquisicion', 'adquisición', 'contratacion', 'contratación', 'servicio', 'para', 'gerencia', 'regional', 'marco'];
    const lista = (texto ?? '').toLowerCase().match(/[a-záéíóúñü]{4,}/g) ?? [];
    return [...new Set(lista)].filter(p => !omitir.includes(p)).slice(0, 14);
  }

  guardarPalabra(): void {
    const p = this.palabra().trim();
    const destino = this.lineaDest();
    const f = this.filtros().find(x => String(x.id) === destino);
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
        this.recargar(false);
      },
      error: () => this.msgPalabra.set('No se pudo guardar.'),
    });
  }

  // ---- Detalle (drawer) ----
  abrir(c: Contrato): void {
    this.itemAbierto.set(null);
    this.palabra.set(''); this.lineaDest.set(''); this.lineaNueva.set(''); this.msgPalabra.set('');
    this.sel.set({ ...c, archivos: undefined });
    this.errorAsig.set('');
    this.cargarAsignacionesContrato(c.id_contrato);
    this.api.detalle(c.id_contrato).subscribe({
      next: (d: Contrato) => {
        if (this.sel()?.id_contrato === d.id_contrato) this.sel.set(d);
        if (d.archivos) {
          const n = d.archivos.length;
          this.conteoArch.update((m: Partial<Record<number, number>>) => ({ ...m, [d.id_contrato]: n }));
        }
      },
      error: () => {
        if (this.sel()?.id_contrato === c.id_contrato) this.sel.set({ ...c, archivos: [] });
      },
    });
  }

    cotizar(c: Contrato): void {
    if (!this.auth.puede('menor:cotizar')) { this.abrir(c); return; }
    this.cotizando.set(c);
  }

  cerrar(): void {
    this.sel.set(null);
    this.visor.set(null);
  }

// ---- Asignaciones (solo quien puede cotizar) ----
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
      },
      error: (e: any) => {
        this.asignando.set(false);
        this.errorAsig.set(typeof e?.error?.detail === 'string' ? e.error.detail : 'No se pudo asignar');
      },
    });
  }

  estadoNombre(e: EstadoAsig): string { return ESTADOS_ASIG[e] ?? e; }

  // ---- Visor de documentos (modal) ----
private esMovil(): boolean {
  return (
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform)) // iPad con iPadOS
  );
}

abrirArchivo(a: any): void {
  const nombre = this.archivoNombre(a);
  const url = this.archivoUrl(a);
  const tipo = this.tipoArchivo(nombre);

  // Word, Excel, etc.: se descarga y lo abre el programa del equipo
  if (tipo === 'otro') {
    this.descargando.set(nombre);
    setTimeout(() => this.descargando.set(''), 3500);
    window.location.href = url;
    return;
  }
  // PDF en móvil: pestaña nueva
  if (tipo === 'pdf' && this.esMovil()) {
    window.open(url, '_blank');
    return;
  }
  this.visorT0 = Date.now();
  this.visorCargando.set(true);
  this.visor.set({ nombre, url, tipo, id: this.archivoId(a) });
  this.chatAbierto.set(false);
  this.conChat.set(false);
  this.visorPagina.set('');
}



  private async pintarDocx(v: Visor, el: HTMLElement): Promise<void> {
    this.docxError.set(false);
    try {
      let blob: Blob;
      if (/\.doc$/i.test(v.nombre)) {
        const idc = this.sel()?.id_contrato;
        if (!idc || !v.id) throw new Error('sin datos');
        blob = await vistaWordAntiguo(this.auth.token() ?? '', idc, Number(v.id));
      } else {
        const r = await fetch(v.url);
        if (!r.ok) throw new Error('descarga');
        blob = await r.blob();
      }
      const { renderAsync } = await import('docx-preview');
      el.innerHTML = '';
      await renderAsync(blob, el, undefined, { inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true });
    } catch {
      this.docxError.set(true);
    } finally {
      this.finCargaVisor();
    }
  }



  /** Descarga el archivo directamente, sin abrir el visor */
  descargarArchivo(a: any): void {
    const nombre = this.archivoNombre(a);
    this.descargando.set(nombre);
    setTimeout(() => this.descargando.set(''), 3500);
    const link = document.createElement('a');
    link.href = this.archivoUrl(a);
    link.download = nombre;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  /** Varita mágica: abre el documento con el asistente al costado */
  abrirArchivoIA(a: any): void {
    const nombre = this.archivoNombre(a);
    const tipo = this.tipoArchivo(nombre);
    this.visorT0 = Date.now();
    this.visorCargando.set(tipo !== 'otro');
    this.visorPagina.set('');
    this.visor.set({ nombre, url: this.archivoUrl(a), tipo, id: this.archivoId(a) });
    this.chatAbierto.set(true);
    this.conChat.set(true);
    this.vistaMovil.set(this.esMovil() ? 'chat' : 'doc');
  }

  toggleChat(): void {
    const on = !this.chatAbierto();
    this.chatAbierto.set(on);
    if (on) this.vistaMovil.set(this.esMovil() ? 'chat' : 'doc');
  }

  /** Clic en una cita [Pág. N] del asistente */
  irPagina(n: number): void {
    this.visorPagina.set(`page=${n}&k=${Date.now() % 100000}`);
    this.vistaMovil.set('doc');
  }

  /** Oculta el loader del visor, pero nunca antes de 0,7 s para que se alcance a ver */
  finCargaVisor(): void {
    const falta = Math.max(0, 700 - (Date.now() - this.visorT0));
    setTimeout(() => this.visorCargando.set(false), falta);
  }
  
  cerrarVisor(): void {
    this.visorCargando.set(false);
    this.visor.set(null);
    this.chatAbierto.set(false);
    this.visorPagina.set('');
  }

    // ---- Sesión SEACE (usa las credenciales del .env del backend) ----
  private cargarSesion(): void {
    this.api.sesion().subscribe({
      next: (s: Sesion) => this.sesion.set(s),
      error: () => this.sesion.set(null),
    });
  }

  iniciarSesionErp(): void {
    if (this.iniciandoSesion()) return;
    this.iniciandoSesion.set(true);
    this.errorSesion.set('');
    this.api.iniciarSesion().subscribe({
      next: (s: Sesion) => {
        this.sesion.set(s);
        this.iniciandoSesion.set(false);
      },
      error: (e: any) => {
        this.errorSesion.set(e?.error?.detail ?? 'No se pudo iniciar sesión');
        this.iniciandoSesion.set(false);
      },
    });
  }

  // Escape: primero cierra el modal del documento, luego el drawer
  onEscape(): void {
    if (this.modalLinea()) this.cerrarLinea();
    else if (this.visor()) this.cerrarVisor();
    else if (this.sel()) this.cerrar();
  }

  private tipoArchivo(nombre: string): TipoVisor {
    const ext = nombre.split('.').pop()?.toLowerCase() ?? '';
    if (ext === 'pdf') return 'pdf';
    if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return 'imagen';
    if (ext === 'docx' || ext === 'doc') return 'docx';
    return 'otro';
  }

  // ---- Helpers de presentación ----

    iniciales(nombre: string | null | undefined): string {
    const p = (nombre ?? '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return '?';
    return (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  tono(id: number): number { return Math.abs(Number(id) || 0) % 5; }

    /** Estado de una etapa del cronograma según sus fechas */
  estadoEtapa(e: any): 'hecha' | 'actual' | 'pendiente' {
    const ahora = new Date();
    const ini = this.parse(e?.inicio);
    const fin = this.parse(e?.fin);
    if (fin && fin < ahora) return 'hecha';
    if (ini && ini <= ahora) return 'actual';
    return 'pendiente';
  }
  tipoLabel(c: Contrato): string { return c.objeto || 'Sin tipo'; }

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

  /** Parte la fecha en día/mes y hora para la tarjeta: { dia: '04 dic', hora: '11:04 a. m.' } */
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
    const d = new Date(s.includes('T') ? s : s.replace(' ', 'T'));
    if (isNaN(d.getTime())) return '—';
    const min = Math.floor((d.getTime() - Date.now()) / 60000);
    if (min <= 0) return 'Ahora';
    const dias = Math.floor(min / 1440);
    const horas = Math.floor((min % 1440) / 60);
    const mins = min % 60;
    if (dias > 0) return horas ? `${dias} d ${horas} h` : `${dias} d`;
    if (horas > 0) return mins ? `${horas} h ${mins} min` : `${horas} h`;
    return `${mins} min`;
  }

  // ---- Publicado hace... (se actualiza cada minuto) ----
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

  disponible(c: Contrato): boolean {
    if (c.id_estado !== 2) return false;
    const ini = this.parse(c.fec_ini_cot);
    const fin = this.parse(c.fec_fin_cot);
    const ahora = new Date();
    if (ini && ini > ahora) return false;
    if (fin && fin < ahora) return false;
    return true;
  }

  est(c: Contrato): Est {
    if (c.id_estado !== 2) return { tipo: 'off', label: 'Estado', valor: c.estado };
    const ahora = new Date();
    const ini = this.parse(c.fec_ini_cot);
    const fin = this.parse(c.fec_fin_cot);
    if (ini && ini > ahora) return { tipo: 'warn', label: 'Inicia', valor: this.fecha(c.fec_ini_cot) };
    if (!fin) return { tipo: 'ok', label: 'Estado', valor: c.estado };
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

  // ---- Archivos (AJUSTAR según tu archivos.py) ----
// ---- Archivos ----
archivoId(a: any): string | number {
  return a?.idContratoArchivo;
}

archivoNombre(a: any): string {
  return a?.nombre ?? 'archivo.pdf';
}

  archivoUrl(a: any): string {
    const t = encodeURIComponent(this.auth.token() ?? '');
    return `${API}/archivo/${this.archivoId(a)}?nombre=${encodeURIComponent(this.archivoNombre(a))}&token=${t}`;
  }
}