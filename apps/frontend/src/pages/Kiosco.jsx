import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { asignarComputadora, consultarIdentificacion, iniciarIdentificacion } from "../api/biometria";
import { listarLaboratorios } from "../api/ocupacion";
import { consultarPlano } from "../api/ocupacion";
import { MensajeError, MensajeExito } from "../components/Mensajes";

function urlWebSocket(token) {
  const apiBase = import.meta.env.VITE_API_URL || "http://localhost:3000/api/v1";
  const base = import.meta.env.VITE_WS_URL || apiBase.replace(/\/api\/v1\/?$/, "").replace(/^http/, "ws");
  return `${base}/ws/kiosco?token=${encodeURIComponent(token)}`;
}

export function Kiosco() {
  const [laboratorios, setLaboratorios] = useState(null);
  const [laboratorioId, setLaboratorioId] = useState("");
  const [modo, setModo] = useState(null);
  const [identidad, setIdentidad] = useState(null);
  const [estado, setEstado] = useState("Selecciona un laboratorio activo");
  const [error, setError] = useState(null);
  const [mensaje, setMensaje] = useState("");
  const [cargando, setCargando] = useState(true);
  const [activando, setActivando] = useState(false);
  const [asignando, setAsignando] = useState(null);
  const socketRef = useRef(null);

  useEffect(() => {
    let vigente = true;
    async function cargarLaboratorios() {
      try {
        const { laboratorios: lista } = await listarLaboratorios();
        const activos = (await Promise.all(lista.map(async (laboratorio) => {
          const plano = await consultarPlano(laboratorio.id);
          return plano.sesion?.estado === "ABIERTA" && plano.laboratorio.habilitado
            ? { id: laboratorio.id, nombre: laboratorio.nombre, ubicacion: laboratorio.ubicacion }
            : null;
        }))).filter(Boolean);
        if (vigente) setLaboratorios(activos);
      } catch (problema) {
        if (vigente) {
          setLaboratorios([]);
          setError(problema);
        }
      } finally {
        if (vigente) setCargando(false);
      }
    }
    cargarLaboratorios();
    return () => {
      vigente = false;
      socketRef.current?.close();
    };
  }, []);

  function recibir(resultado, dato) {
    if (dato.modo_id !== resultado.modo_id) return;
    if (dato.tipo === "IDENTIFICACION_RECIBIDA") {
      setIdentidad(dato);
      setError(null);
      setMensaje("");
      setEstado("Selecciona una computadora disponible");
    }
    if (dato.tipo === "HUELLA_NO_REGISTRADA") {
      setError(new Error("Huella no registrada. Intenta nuevamente."));
      setEstado("Coloca una huella registrada");
    }
    if (dato.tipo === "ASISTENCIA_YA_REGISTRADA") {
      setError(new Error("Tu asistencia ya fue registrada en esta sesión."));
      setEstado("Puedes retirar tu huella");
    }
    if (dato.tipo === "ASIGNACION_COMPLETADA") {
      setIdentidad(null);
      setMensaje(`Ingreso registrado en ${dato.computadora.codigo_pc}.`);
      setEstado("Coloca la siguiente huella");
    }
  }

  function conectarSocket(resultado) {
    const socket = new WebSocket(urlWebSocket(localStorage.getItem("token")));
    socketRef.current = socket;
    socket.onopen = () => {
      setError(null);
      setEstado("Coloca tu huella en el lector");
      socket.send(JSON.stringify({ tipo: "SUSCRIBIR_MODO", modo_id: resultado.modo_id }));
      consultarIdentificacion(resultado.modo_id, resultado.dispositivo_id)
        .then((pendiente) => pendiente && recibir(resultado, { tipo: "IDENTIFICACION_RECIBIDA", ...pendiente }))
        .catch(() => {});
    };
    socket.onmessage = (evento) => recibir(resultado, JSON.parse(evento.data));
    socket.onerror = () => setError(new Error("No se pudo conectar con el dashboard en tiempo real"));
    socket.onclose = () => {
      if (socketRef.current === socket) setEstado("Conexión cerrada. Activa el kiosco nuevamente.");
    };
  }

  async function activarKiosco() {
    if (!laboratorioId || activando) return;
    setActivando(true);
    setError(null);
    setMensaje("");
    try {
      const resultado = await iniciarIdentificacion({ laboratorio_id: Number(laboratorioId) });
      setModo(resultado);
      setEstado("Coloca tu huella en el lector");
      conectarSocket(resultado);
    } catch (problema) {
      setError(problema);
    } finally {
      setActivando(false);
    }
  }

  async function seleccionar(pc) {
    if (asignando || !modo || !identidad) return;
    setAsignando(pc.id);
    setError(null);
    try {
      await asignarComputadora({
        dispositivo_id: modo.dispositivo_id,
        modo_id: identidad.modo_id,
        evento_id: identidad.evento_id,
        computadora_id: pc.id,
      });
    } catch (problema) {
      setError(problema);
    } finally {
      setAsignando(null);
    }
  }

  return (
    <section className="tarjeta ancho kiosco">
      <div className="cabecera-pagina">
        <div>
          <h1>Kiosko de acceso</h1>
          <p>{estado}</p>
        </div>
        <Link className="accion" to="/ocupacion">Volver</Link>
      </div>
      <MensajeError error={error} />
      <MensajeExito mensaje={mensaje} />
      {!modo && (
        <>
          <label htmlFor="kiosko-laboratorio">Laboratorio activo</label>
          {cargando ? <p className="cargando">Cargando laboratorios activos…</p> : (
            <>
              <select
                id="kiosko-laboratorio"
                value={laboratorioId}
                onChange={(evento) => setLaboratorioId(evento.target.value)}
                disabled={activando || laboratorios.length === 0}
              >
                <option value="">Selecciona un laboratorio</option>
                {laboratorios.map((laboratorio) => (
                  <option key={laboratorio.id} value={laboratorio.id}>
                    {laboratorio.nombre}{laboratorio.ubicacion ? ` · ${laboratorio.ubicacion}` : ""}
                  </option>
                ))}
              </select>
              {laboratorios.length === 0 && <p className="vacio">No hay laboratorios activos disponibles.</p>}
              <button type="button" onClick={activarKiosco} disabled={!laboratorioId || activando}>
                {activando ? "Activando lector…" : "Poner sensor en espera"}
              </button>
            </>
          )}
        </>
      )}
      {modo && !identidad && !error && <p className="kiosco-espera">Esperando la huella del estudiante</p>}
      {identidad && (
        <>
          <p>Hola, {identidad.estudiante.nombre} {identidad.estudiante.apellido}. Selecciona una PC:</p>
          {identidad.computadoras.length === 0 ? (
            <p className="vacio">No hay computadoras disponibles.</p>
          ) : (
            <div className="kiosco-pcs">
              {identidad.computadoras.map((pc) => (
                <button key={pc.id} type="button" disabled={Boolean(asignando)} onClick={() => seleccionar(pc)}>
                  {asignando === pc.id ? "Asignando…" : pc.codigo_pc}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
