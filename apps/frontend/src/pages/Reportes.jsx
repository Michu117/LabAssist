import { useEffect, useState } from "react";
import {
  actualizarPeriodo,
  consultarAsistencia,
  consultarUtilizacion,
  crearAsignatura,
  crearPeriodo,
  descargarReporte,
  obtenerOpciones,
} from "../api/reportes";
import { GraficosReporte } from "../components/GraficosReporte";
import { MensajeError, MensajeExito } from "../components/Mensajes";
import "./Reportes.css";

const FILTROS_VACIOS = {
  periodo_id: "",
  laboratorio_id: "",
  carrera: "",
  ciclo: "",
  paralelo: "",
  asignatura_id: "",
  fecha_inicio: "",
  fecha_fin: "",
};
const PERIODO_VACIO = { id: "", nombre: "", fecha_inicio: "", fecha_fin: "" };
const ASIGNATURA_VACIA = { carrera: "", ciclo: "", paralelo: "", nombre: "", codigo: "" };

const fechaHora = new Intl.DateTimeFormat("es-EC", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Guayaquil",
});
const numero = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 2 });

const ETIQUETAS_ESTADO = {
  PRESENTE: "Presente",
  AUSENTE: "Ausente",
  PENDIENTE: "Pendiente",
  COMPLETO: "Completo",
  EN_CURSO: "En curso",
  ANOMALO: "Anómalo",
};

function formatearFechaHora(valor) {
  return valor ? fechaHora.format(new Date(valor)) : "—";
}

function textoOguion(valor) {
  return valor === null || valor === undefined || valor === "" ? "—" : valor;
}

function etiquetaAsignatura(fila) {
  if (!fila.asignatura) return "—";
  return fila.asignatura_codigo
    ? `${fila.asignatura_codigo} · ${fila.asignatura}`
    : fila.asignatura;
}

function Estado({ estado }) {
  const clase = `estado estado-${String(estado).toLowerCase().replace(/_/g, "-")}`;
  return <span className={clase}>{ETIQUETAS_ESTADO[estado] || estado}</span>;
}

function Resumen({ tipo, resumen }) {
  if (tipo === "ASISTENCIA") {
    return (
      <dl className="reporte-resumen">
        <div><dt>Registros cerrados</dt><dd>{resumen.total_registros}</dd></div>
        <div><dt>Presentes</dt><dd>{resumen.presentes}</dd></div>
        <div><dt>Ausentes</dt><dd>{resumen.ausentes}</dd></div>
        <div><dt>Pendientes</dt><dd>{resumen.pendientes}</dd></div>
        <div><dt>Sesiones</dt><dd>{resumen.sesiones}</dd></div>
        <div><dt>Estudiantes</dt><dd>{resumen.estudiantes}</dd></div>
        <div>
          <dt>Asistencia</dt>
          <dd>{resumen.porcentaje_asistencia === null ? "—" : `${numero.format(resumen.porcentaje_asistencia)} %`}</dd>
        </div>
      </dl>
    );
  }

  return (
    <dl className="reporte-resumen">
      <div><dt>Intervalos</dt><dd>{resumen.intervalos_total}</dd></div>
      <div><dt>Válidos</dt><dd>{resumen.intervalos_validos}</dd></div>
      <div><dt>En curso</dt><dd>{resumen.intervalos_en_curso}</dd></div>
      <div><dt>Anómalos</dt><dd>{resumen.intervalos_anomalos}</dd></div>
      <div><dt>Horas válidas</dt><dd>{numero.format(resumen.horas_validas)} h</dd></div>
      <div><dt>Duración</dt><dd>{resumen.duracion_total}</dd></div>
      <div><dt>Computadoras</dt><dd>{resumen.computadoras}</dd></div>
    </dl>
  );
}

function TablaAsistencia({ detalle }) {
  if (detalle.length === 0) {
    return <p className="vacio">Sin registros de asistencia para los filtros seleccionados.</p>;
  }
  return (
    <div className="tabla-scroll" role="region" aria-label="Detalle de asistencia; desplazamiento horizontal" tabIndex={0}>
      <table className="tabla-reporte">
        <caption>Detalle de asistencia</caption>
        <thead>
          <tr>
            <th scope="col">Fecha</th>
            <th scope="col">Laboratorio</th>
            <th scope="col">Estudiante</th>
            <th scope="col">Carrera</th>
            <th scope="col">Ciclo</th>
            <th scope="col">Paralelo</th>
            <th scope="col">Asignatura</th>
            <th scope="col">Estado</th>
            <th scope="col">Entrada</th>
            <th scope="col">Salida</th>
            <th scope="col">Computadora</th>
          </tr>
        </thead>
        <tbody>
          {detalle.map((fila) => (
            <tr key={`${fila.sesion_id}-${fila.estudiante_id}`}>
              <td>{fila.fecha}</td>
              <td>{fila.laboratorio}</td>
              <td>
                {fila.estudiante}
                {fila.cedula && <span className="celda-secundaria">{fila.cedula}</span>}
              </td>
              <td>{textoOguion(fila.carrera)}</td>
              <td>{textoOguion(fila.ciclo)}</td>
              <td>{textoOguion(fila.paralelo)}</td>
              <td>{etiquetaAsignatura(fila)}</td>
              <td><Estado estado={fila.estado} /></td>
              <td>{formatearFechaHora(fila.entrada)}</td>
              <td>{formatearFechaHora(fila.salida)}</td>
              <td>{textoOguion(fila.codigo_pc)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TablaUtilizacion({ detalle }) {
  if (detalle.length === 0) {
    return <p className="vacio">Sin intervalos de utilización para los filtros seleccionados.</p>;
  }
  return (
    <div className="tabla-scroll" role="region" aria-label="Detalle de utilización; desplazamiento horizontal" tabIndex={0}>
      <table className="tabla-reporte">
        <caption>Detalle de utilización</caption>
        <thead>
          <tr>
            <th scope="col">Fecha</th>
            <th scope="col">Laboratorio</th>
            <th scope="col">Computadora</th>
            <th scope="col">Estudiante</th>
            <th scope="col">Carrera</th>
            <th scope="col">Ciclo</th>
            <th scope="col">Paralelo</th>
            <th scope="col">Asignatura</th>
            <th scope="col">Entrada</th>
            <th scope="col">Salida</th>
            <th scope="col">Duración</th>
            <th scope="col">Estado</th>
          </tr>
        </thead>
        <tbody>
          {detalle.map((fila) => (
            <tr key={fila.reserva_id}>
              <td>{fila.fecha}</td>
              <td>{fila.laboratorio}</td>
              <td>{fila.codigo_pc}</td>
              <td>
                {fila.estudiante}
                {fila.cedula && <span className="celda-secundaria">{fila.cedula}</span>}
              </td>
              <td>{textoOguion(fila.carrera)}</td>
              <td>{textoOguion(fila.ciclo)}</td>
              <td>{textoOguion(fila.paralelo)}</td>
              <td>{etiquetaAsignatura(fila)}</td>
              <td>{formatearFechaHora(fila.entrada)}</td>
              <td>{formatearFechaHora(fila.salida)}</td>
              <td title={fila.motivo || undefined}>{textoOguion(fila.duracion)}</td>
              <td title={fila.motivo || undefined}><Estado estado={fila.estado} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FiltrosEfectivos({ filtros, corte }) {
  return (
    <dl className="filtros-efectivos">
      <div><dt>Período</dt><dd>{filtros.periodo ? `${filtros.periodo.nombre} (${filtros.periodo.fecha_inicio} a ${filtros.periodo.fecha_fin})` : "Sin período"}</dd></div>
      <div><dt>Laboratorio</dt><dd>{filtros.laboratorio ? `${filtros.laboratorio.codigo ? `${filtros.laboratorio.codigo} — ` : ""}${filtros.laboratorio.nombre}` : "Todos"}</dd></div>
      <div><dt>Carrera</dt><dd>{textoOguion(filtros.carrera)}</dd></div>
      <div><dt>Ciclo</dt><dd>{textoOguion(filtros.ciclo)}</dd></div>
      <div><dt>Paralelo</dt><dd>{textoOguion(filtros.paralelo)}</dd></div>
      <div><dt>Asignatura</dt><dd>{filtros.asignatura ? `${filtros.asignatura.codigo ? `${filtros.asignatura.codigo} · ` : ""}${filtros.asignatura.nombre}${filtros.asignatura.ciclo ? ` (${filtros.asignatura.ciclo}${filtros.asignatura.paralelo ? ` · ${filtros.asignatura.paralelo}` : ""})` : ""}` : "Todas"}</dd></div>
      <div><dt>Fechas</dt><dd>{filtros.fecha_inicio || "Sin límite"} a {filtros.fecha_fin || "Sin límite"}</dd></div>
      <div><dt>Corte</dt><dd>{formatearFechaHora(corte)}</dd></div>
    </dl>
  );
}

export function Reportes() {
  const [opciones, setOpciones] = useState(null);
  const [errorOpciones, setErrorOpciones] = useState(null);
  const [revisionOpciones, setRevisionOpciones] = useState(0);
  const [tipo, setTipo] = useState("ASISTENCIA");
  const [filtros, setFiltros] = useState(FILTROS_VACIOS);
  const [resultado, setResultado] = useState(null);
  const [filtrosConsultados, setFiltrosConsultados] = useState(null);
  const [consultando, setConsultando] = useState(false);
  const [errorConsulta, setErrorConsulta] = useState(null);
  const [exportando, setExportando] = useState(false);
  const [errorExportacion, setErrorExportacion] = useState(null);
  const [mensaje, setMensaje] = useState("");
  const [periodoForm, setPeriodoForm] = useState(PERIODO_VACIO);
  const [guardandoPeriodo, setGuardandoPeriodo] = useState(false);
  const [errorPeriodo, setErrorPeriodo] = useState(null);
  const [asignaturaForm, setAsignaturaForm] = useState(ASIGNATURA_VACIA);
  const [guardandoAsignatura, setGuardandoAsignatura] = useState(false);
  const [errorAsignatura, setErrorAsignatura] = useState(null);

  useEffect(() => {
    let vigente = true;
    setErrorOpciones(null);
    obtenerOpciones()
      .then((data) => vigente && setOpciones(data))
      .catch((problema) => vigente && setErrorOpciones(problema));
    return () => { vigente = false; };
  }, [revisionOpciones]);

  const periodos = opciones?.periodos ?? [];
  const ciclosDisponibles = opciones
    ? [...new Set(
      opciones.ciclos
        .filter((item) => !filtros.carrera || item.carrera === filtros.carrera)
        .map((item) => item.ciclo)
    )]
    : [];
  const paralelosDisponibles = opciones
    ? [...new Set(
      opciones.ciclos
        .filter((item) => (!filtros.carrera || item.carrera === filtros.carrera)
          && (!filtros.ciclo || item.ciclo === filtros.ciclo)
          && item.paralelo)
        .map((item) => item.paralelo)
    )]
    : [];
  const asignaturasDisponibles = opciones?.asignaturas?.filter((item) => (
    (!filtros.carrera || item.carrera === filtros.carrera)
      && (!filtros.ciclo || item.ciclo === filtros.ciclo)
      && (!filtros.paralelo || item.paralelo === filtros.paralelo)
  )) ?? [];
  const hayCambios = Boolean(
    resultado && filtrosConsultados !== JSON.stringify(filtros)
  );

  function cambiarFiltro(evento) {
    const { name, value } = evento.target;
    setFiltros((actual) => {
      const siguiente = { ...actual, [name]: value };
      if (name === "carrera" && opciones) {
        const validos = opciones.ciclos
          .filter((item) => item.carrera === value)
          .map((item) => item.ciclo);
        if (!validos.includes(siguiente.ciclo)) siguiente.ciclo = "";
      }
      const ciclosCompatibles = opciones?.ciclos.filter((item) => (
        (!siguiente.carrera || item.carrera === siguiente.carrera)
          && (!siguiente.ciclo || item.ciclo === siguiente.ciclo)
      )) ?? [];
      if (siguiente.paralelo && !ciclosCompatibles.some((item) => item.paralelo === siguiente.paralelo)) {
        siguiente.paralelo = "";
      }
      if (siguiente.asignatura_id && !opciones?.asignaturas?.some((item) => (
          String(item.id) === siguiente.asignatura_id
            && (!siguiente.carrera || item.carrera === siguiente.carrera)
            && (!siguiente.ciclo || item.ciclo === siguiente.ciclo)
            && (!siguiente.paralelo || item.paralelo === siguiente.paralelo)
        ))) siguiente.asignatura_id = "";
      return siguiente;
    });
  }

  function cambiarTipo(nuevoTipo) {
    if (nuevoTipo === tipo) return;
    setTipo(nuevoTipo);
    setResultado(null);
    setFiltrosConsultados(null);
    setErrorConsulta(null);
    setErrorExportacion(null);
    setMensaje("");
  }

  function limpiarFiltros() {
    setFiltros(FILTROS_VACIOS);
    setResultado(null);
    setFiltrosConsultados(null);
    setErrorConsulta(null);
    setErrorExportacion(null);
    setMensaje("");
  }

  async function consultar(evento) {
    evento.preventDefault();
    if (consultando) return;
    setConsultando(true);
    setErrorConsulta(null);
    setErrorExportacion(null);
    setMensaje("");
    try {
      const data = tipo === "ASISTENCIA"
        ? await consultarAsistencia(filtros)
        : await consultarUtilizacion(filtros);
      setResultado(data);
      setFiltrosConsultados(JSON.stringify(filtros));
    } catch (problema) {
      setErrorConsulta(problema);
    } finally {
      setConsultando(false);
    }
  }

  async function exportar() {
    if (!resultado || exportando) return;
    setExportando(true);
    setErrorExportacion(null);
    setMensaje("");
    try {
      const { blob, nombre } = await descargarReporte(resultado.consulta_id);
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = nombre;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMensaje(`PDF generado: ${nombre}`);
    } catch (problema) {
      setErrorExportacion(problema);
    } finally {
      setExportando(false);
    }
  }

  function editarPeriodo(periodo) {
    setPeriodoForm({
      id: String(periodo.id),
      nombre: periodo.nombre,
      fecha_inicio: periodo.fecha_inicio,
      fecha_fin: periodo.fecha_fin,
    });
    setErrorPeriodo(null);
  }

  async function guardarPeriodo(evento) {
    evento.preventDefault();
    if (guardandoPeriodo) return;
    setGuardandoPeriodo(true);
    setErrorPeriodo(null);
    setMensaje("");
    try {
      const datos = {
        nombre: periodoForm.nombre,
        fecha_inicio: periodoForm.fecha_inicio,
        fecha_fin: periodoForm.fecha_fin,
      };
      if (periodoForm.id) await actualizarPeriodo(Number(periodoForm.id), datos);
      else await crearPeriodo(datos);
      setMensaje(periodoForm.id ? "Período actualizado." : "Período registrado.");
      setPeriodoForm(PERIODO_VACIO);
      setRevisionOpciones((valor) => valor + 1);
    } catch (problema) {
      setErrorPeriodo(problema);
    } finally {
      setGuardandoPeriodo(false);
    }
  }

  async function guardarAsignatura(evento) {
    evento.preventDefault();
    if (guardandoAsignatura) return;
    setGuardandoAsignatura(true);
    setErrorAsignatura(null);
    try {
      await crearAsignatura({
        ...asignaturaForm,
      });
      setAsignaturaForm(ASIGNATURA_VACIA);
      setMensaje("Asignatura registrada.");
      setRevisionOpciones((valor) => valor + 1);
    } catch (problema) {
      setErrorAsignatura(problema);
    } finally {
      setGuardandoAsignatura(false);
    }
  }

  return (
    <section className="tarjeta ancho reportes">
      <h1>Reportes académicos</h1>
      <p className="reportes-intro">
        Consulta asistencia y utilización con los mismos filtros y totales en pantalla y en el PDF.
        El PDF se genera a partir de la última consulta mostrada.
      </p>

      <div className="reportes-pestanas" role="group" aria-label="Tipo de reporte">
        <button
          type="button"
          aria-pressed={tipo === "ASISTENCIA"}
          className={tipo === "ASISTENCIA" ? "activa" : ""}
          onClick={() => cambiarTipo("ASISTENCIA")}
        >
          Asistencia
        </button>
        <button
          type="button"
          aria-pressed={tipo === "UTILIZACION"}
          className={tipo === "UTILIZACION" ? "activa" : ""}
          onClick={() => cambiarTipo("UTILIZACION")}
        >
          Utilización
        </button>
      </div>

      <MensajeError error={errorOpciones} />
      {errorOpciones && (
        <button type="button" onClick={() => setRevisionOpciones((valor) => valor + 1)}>
          Reintentar opciones
        </button>
      )}
      {!opciones && !errorOpciones && <p className="cargando">Cargando filtros…</p>}

      {opciones && (
        <>
          <form className="reportes-filtros" onSubmit={consultar}>
            <div className="fila">
              <label>
                Período académico
                <select name="periodo_id" value={filtros.periodo_id} onChange={cambiarFiltro} disabled={consultando}>
                  <option value="">Sin período (solo rango de fechas)</option>
                  {periodos.map((periodo) => (
                    <option key={periodo.id} value={periodo.id}>{periodo.nombre}</option>
                  ))}
                </select>
              </label>
              <label>
                Laboratorio
                <select name="laboratorio_id" value={filtros.laboratorio_id} onChange={cambiarFiltro} disabled={consultando}>
                  <option value="">Todos los laboratorios</option>
                  {opciones.laboratorios.map((laboratorio) => (
                    <option key={laboratorio.id} value={laboratorio.id}>
                      {laboratorio.codigo ? `${laboratorio.codigo} — ${laboratorio.nombre}` : laboratorio.nombre}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="fila">
              <label>
                Carrera
                <select name="carrera" value={filtros.carrera} onChange={cambiarFiltro} disabled={consultando}>
                  <option value="">Todas las carreras</option>
                  {opciones.carreras.map((carrera) => (
                    <option key={carrera} value={carrera}>{carrera}</option>
                  ))}
                </select>
              </label>
              <label>
                Ciclo
                <select name="ciclo" value={filtros.ciclo} onChange={cambiarFiltro} disabled={consultando}>
                  <option value="">Todos los ciclos</option>
                  {ciclosDisponibles.map((ciclo) => (
                    <option key={ciclo} value={ciclo}>{ciclo}</option>
                  ))}
                </select>
              </label>
              <label>
                Paralelo
                <select name="paralelo" value={filtros.paralelo} onChange={cambiarFiltro} disabled={consultando}>
                  <option value="">Todos los paralelos</option>
                  {paralelosDisponibles.map((paralelo) => (
                    <option key={paralelo} value={paralelo}>{paralelo}</option>
                  ))}
                </select>
              </label>
              <label>
                Asignatura
                <select name="asignatura_id" value={filtros.asignatura_id} onChange={cambiarFiltro} disabled={consultando}>
                  <option value="">Todas las asignaturas</option>
                  {asignaturasDisponibles.map((asignatura) => (
                    <option key={asignatura.id} value={asignatura.id}>
                      {asignatura.codigo ? `${asignatura.codigo} · ` : ""}{asignatura.nombre} · {asignatura.ciclo}{asignatura.paralelo ? ` ${asignatura.paralelo}` : ""} ({asignatura.carrera})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="fila">
              <label>
                Desde
                <input type="date" name="fecha_inicio" value={filtros.fecha_inicio} onChange={cambiarFiltro} disabled={consultando} />
              </label>
              <label>
                Hasta
                <input type="date" name="fecha_fin" value={filtros.fecha_fin} onChange={cambiarFiltro} disabled={consultando} />
              </label>
            </div>
            <div className="reportes-acciones">
              <button type="submit" disabled={consultando}>
                {consultando ? "Consultando…" : "Generar reporte"}
              </button>
              <button type="button" className="accion" onClick={limpiarFiltros} disabled={consultando}>
                Limpiar filtros
              </button>
            </div>
          </form>

          <details className="periodos-gestor">
            <summary>Gestionar períodos académicos</summary>
            <p>
              El período es un catálogo de fechas. Al consultar, se intersecta con el rango
              seleccionado; no se deduce del nombre del período.
            </p>
            <MensajeError error={errorPeriodo} />
            <form onSubmit={guardarPeriodo}>
              <div className="fila">
                <label>
                  Nombre
                  <input
                    value={periodoForm.nombre}
                    onChange={(evento) => setPeriodoForm((actual) => ({ ...actual, nombre: evento.target.value }))}
                    maxLength={100}
                    required
                    disabled={guardandoPeriodo}
                  />
                </label>
                <label>
                  Inicio
                  <input
                    type="date"
                    value={periodoForm.fecha_inicio}
                    onChange={(evento) => setPeriodoForm((actual) => ({ ...actual, fecha_inicio: evento.target.value }))}
                    required
                    disabled={guardandoPeriodo}
                  />
                </label>
              </div>
              <label>
                Fin
                <input
                  type="date"
                  value={periodoForm.fecha_fin}
                  onChange={(evento) => setPeriodoForm((actual) => ({ ...actual, fecha_fin: evento.target.value }))}
                  required
                  disabled={guardandoPeriodo}
                />
              </label>
              <div className="reportes-acciones">
                <button type="submit" disabled={guardandoPeriodo}>
                  {guardandoPeriodo ? "Guardando…" : periodoForm.id ? "Actualizar período" : "Registrar período"}
                </button>
                {periodoForm.id && (
                  <button type="button" className="accion" onClick={() => setPeriodoForm(PERIODO_VACIO)} disabled={guardandoPeriodo}>
                    Cancelar edición
                  </button>
                )}
              </div>
            </form>
            {periodos.length === 0 ? (
              <p className="vacio">No hay períodos registrados.</p>
            ) : (
              <ul className="periodos-lista">
                {periodos.map((periodo) => (
                  <li key={periodo.id}>
                    <span><strong>{periodo.nombre}</strong> · {periodo.fecha_inicio} a {periodo.fecha_fin}</span>
                    <button type="button" className="accion" onClick={() => editarPeriodo(periodo)}>
                      Editar
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </details>

          <details className="periodos-gestor">
            <summary>Gestionar asignaturas</summary>
            <p>Registrar una asignatura crea o reutiliza su carrera y ciclo curricular, incluido el paralelo si se informa.</p>
            <MensajeError error={errorAsignatura} />
            <form onSubmit={guardarAsignatura}>
              <div className="fila">
                <label>Carrera<input value={asignaturaForm.carrera} onChange={(evento) => setAsignaturaForm((actual) => ({ ...actual, carrera: evento.target.value }))} maxLength={100} required disabled={guardandoAsignatura} /></label>
                <label>Ciclo<input value={asignaturaForm.ciclo} onChange={(evento) => setAsignaturaForm((actual) => ({ ...actual, ciclo: evento.target.value }))} maxLength={20} required disabled={guardandoAsignatura} /></label>
                <label>Paralelo del ciclo (opcional)<input value={asignaturaForm.paralelo} onChange={(evento) => setAsignaturaForm((actual) => ({ ...actual, paralelo: evento.target.value }))} maxLength={20} disabled={guardandoAsignatura} /></label>
              </div>
              <div className="fila">
                <label>Nombre de asignatura<input value={asignaturaForm.nombre} onChange={(evento) => setAsignaturaForm((actual) => ({ ...actual, nombre: evento.target.value }))} maxLength={100} required disabled={guardandoAsignatura} /></label>
                <label>Código<input value={asignaturaForm.codigo} onChange={(evento) => setAsignaturaForm((actual) => ({ ...actual, codigo: evento.target.value }))} maxLength={30} required disabled={guardandoAsignatura} /></label>
              </div>
              <button type="submit" disabled={guardandoAsignatura}>{guardandoAsignatura ? "Guardando…" : "Registrar asignatura"}</button>
            </form>
          </details>

          <MensajeExito mensaje={mensaje} />
          <MensajeError error={errorConsulta} />
          <MensajeError error={errorExportacion} />
          {hayCambios && (
            <p className="reportes-aviso" role="status">
              Los filtros cambiaron. Genera el reporte de nuevo para actualizar la consulta.
            </p>
          )}

          {resultado && (
            <section className="reporte-resultado" aria-labelledby="titulo-resultado">
              <div className="cabecera-pagina">
                <h2 id="titulo-resultado">
                  {tipo === "ASISTENCIA" ? "Reporte de asistencia" : "Reporte de utilización"}
                </h2>
                <button type="button" onClick={exportar} disabled={exportando}>
                  {exportando ? "Generando PDF…" : "Descargar PDF"}
                </button>
              </div>
              <FiltrosEfectivos filtros={resultado.filtros} corte={resultado.corte} />
              <Resumen tipo={resultado.tipo} resumen={resultado.resumen} />
              {resultado.avisos.length > 0 && (
                <ul className="reportes-avisos">
                  {resultado.avisos.map((aviso, indice) => <li key={indice}>{aviso}</li>)}
                </ul>
              )}
              <GraficosReporte seleccion={resultado.graficos.seleccion} />
              {resultado.tipo === "ASISTENCIA"
                ? <TablaAsistencia detalle={resultado.detalle} />
                : <TablaUtilizacion detalle={resultado.detalle} />}
            </section>
          )}

          <details className="reportes-alcance">
            <summary>Alcance y limitaciones</summary>
            <ul>
              <li>{resultado?.filtros?.criterio_fechas || "Las fechas se aplican sobre el inicio de la sesión práctica en America/Guayaquil."}</li>
              <li>La asistencia se calcula por registro estudiante-sesión; las sesiones abiertas sin confirmar quedan como pendientes y no como ausencias.</li>
              <li>La utilización mide desde la confirmación de asistencia hasta el cierre de la sesión; no representa actividad física comprobada del equipo.</li>
              {opciones.limitaciones && Object.entries(opciones.limitaciones).map(([clave, limitacion]) => (
                <li key={clave}><strong>{clave.replace(/_/g, " ")}:</strong> {limitacion.motivo}</li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}
