const numero = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 2 });

function recortar(texto, maximo) {
  const valor = String(texto ?? "");
  return valor.length > maximo ? `${valor.slice(0, maximo - 1)}…` : valor;
}

function punto(cx, cy, radio, angulo) {
  return [cx + radio * Math.cos(angulo), cy + radio * Math.sin(angulo)];
}

function segmento(cx, cy, radio, inicio, fin) {
  const [x1, y1] = punto(cx, cy, radio, inicio);
  const [x2, y2] = punto(cx, cy, radio, fin);
  const grande = fin - inicio > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${x1} ${y1} A ${radio} ${radio} 0 ${grande} 1 ${x2} ${y2} Z`;
}

export function GraficoDona({ grafico }) {
  const total = grafico.total
    ?? grafico.items.reduce((suma, item) => suma + (Number(item.valor) || 0), 0);
  let angulo = -Math.PI / 2;
  const segmentos = grafico.items.map((item) => {
    const barrido = total > 0 ? ((Number(item.valor) || 0) / total) * Math.PI * 2 : 0;
    const segmentoActual = {
      ...item,
      inicio: angulo,
      fin: angulo + barrido,
      porcentaje: total > 0 ? ((Number(item.valor) || 0) * 100) / total : 0,
    };
    angulo += barrido;
    return segmentoActual;
  });
  const resumen = grafico.items
    .map((item) => `${item.etiqueta}: ${item.valor}`)
    .join(", ");

  return (
    <figure className="grafico">
      <figcaption>{grafico.titulo}</figcaption>
      <div className="grafico-dona">
        <svg
          viewBox="0 0 160 160"
          role="img"
          aria-label={`${grafico.titulo}. ${resumen}. Total ${total} ${grafico.unidad}.`}
        >
          {segmentos.map((item) => {
            if (item.valor <= 0) return null;
            const completo = item.fin - item.inicio >= Math.PI * 2 - 0.0001;
            return completo ? (
              <circle key={item.clave} cx="80" cy="80" r="60" fill={item.color}>
                <title>{`${item.etiqueta}: ${item.valor} (${numero.format(item.porcentaje)} %)`}</title>
              </circle>
            ) : (
              <path
                key={item.clave}
                d={segmento(80, 80, 60, item.inicio, item.fin)}
                fill={item.color}
                stroke="#ffffff"
                strokeWidth="1"
              >
                <title>{`${item.etiqueta}: ${item.valor} (${numero.format(item.porcentaje)} %)`}</title>
              </path>
            );
          })}
          <circle cx="80" cy="80" r="30" fill="#ffffff" />
          <text x="80" y="78" textAnchor="middle" className="grafico-dona-total">{total}</text>
          <text x="80" y="92" textAnchor="middle" className="grafico-dona-unidad">{grafico.unidad}</text>
        </svg>
        <ul className="grafico-leyenda">
          {grafico.items.map((item) => (
            <li key={item.clave}>
              <span className="muestra" style={{ background: item.color }} />
              <span>
                {item.etiqueta}: <strong>{item.valor}</strong>{" "}
                ({numero.format(total > 0 ? ((Number(item.valor) || 0) * 100) / total : 0)} %)
              </span>
            </li>
          ))}
        </ul>
      </div>
      {grafico.nota && <p className="grafico-nota">{grafico.nota}</p>}
    </figure>
  );
}

export function GraficoBarrasAgrupadas({ grafico }) {
  const items = grafico.items;
  const maximo = Math.max(
    1,
    ...items.flatMap((item) => [Number(item.presentes) || 0, Number(item.ausentes) || 0])
  );
  const altoFila = 26;
  const anchoEtiqueta = 150;
  const anchoBarra = 280;
  const anchoTotal = anchoEtiqueta + anchoBarra + 100;
  const alto = 40 + items.length * altoFila;
  const resumen = items
    .map((item) => `${item.etiqueta}: ${item.presentes || 0} presentes, ${item.ausentes || 0} ausentes`)
    .join("; ");

  return (
    <figure className="grafico">
      <figcaption>{grafico.titulo}</figcaption>
      <div className="grafico-leyenda-linea">
        <span><span className="muestra" style={{ background: "#15803d" }} /> Presente</span>
        <span><span className="muestra" style={{ background: "#b91c1c" }} /> Ausente</span>
      </div>
      <div className="grafico-scroll" role="region" aria-label={`${grafico.titulo}; desplazamiento horizontal`} tabIndex={0}>
        <svg
          viewBox={`0 0 ${anchoTotal} ${alto}`}
          role="img"
          aria-label={`${grafico.titulo}. ${resumen}.`}
          style={{ minWidth: anchoTotal }}
        >
          <line
            x1={anchoEtiqueta}
            y1="22"
            x2={anchoEtiqueta}
            y2={alto - 12}
            stroke="#cbd5e1"
            strokeWidth="1"
          />
          {items.map((item, indice) => {
            const y = 30 + indice * altoFila;
            const presentes = Number(item.presentes) || 0;
            const ausentes = Number(item.ausentes) || 0;
            const anchoPresentes = (presentes / maximo) * anchoBarra;
            const anchoAusentes = (ausentes / maximo) * anchoBarra;
            return (
              <g key={item.clave}>
                <title>{`${item.etiqueta}: ${presentes} presentes, ${ausentes} ausentes`}</title>
                <text x="0" y={y + 8} className="grafico-etiqueta">
                  {recortar(item.etiqueta, 24)}
                </text>
                <rect
                  x={anchoEtiqueta}
                  y={y}
                  width={anchoPresentes}
                  height="8"
                  fill="#15803d"
                />
                <rect
                  x={anchoEtiqueta}
                  y={y + 10}
                  width={anchoAusentes}
                  height="8"
                  fill="#b91c1c"
                />
                <text x={anchoEtiqueta + anchoBarra + 8} y={y + 8} className="grafico-valor">
                  P {presentes} · A {ausentes}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      {grafico.nota && <p className="grafico-nota">{grafico.nota}</p>}
    </figure>
  );
}

export function GraficoBarras({ grafico }) {
  const usaHoras = grafico.unidad === "horas";
  const items = grafico.items;
  const valores = items.map((item) => (
    usaHoras ? Number(item.horas) || 0 : Number(item.total ?? item.valor) || 0
  ));
  const maximo = Math.max(0.01, ...valores);
  const altoFila = 24;
  const anchoEtiqueta = 220;
  const anchoBarra = 300;
  const anchoTotal = anchoEtiqueta + anchoBarra + 160;
  const alto = 30 + items.length * altoFila;
  const resumen = items
    .map((item) => `${item.etiqueta}: ${usaHoras ? `${numero.format(item.horas)} horas (${item.duracion})` : `${item.total ?? item.valor} ${grafico.unidad}`}`)
    .join("; ");

  return (
    <figure className="grafico">
      <figcaption>{grafico.titulo}</figcaption>
      <div className="grafico-scroll" role="region" aria-label={`${grafico.titulo}; desplazamiento horizontal`} tabIndex={0}>
        <svg
          viewBox={`0 0 ${anchoTotal} ${alto}`}
          role="img"
          aria-label={`${grafico.titulo}. ${resumen}.`}
          style={{ minWidth: anchoTotal }}
        >
          <line
            x1={anchoEtiqueta}
            y1="12"
            x2={anchoEtiqueta}
            y2={alto - 8}
            stroke="#cbd5e1"
            strokeWidth="1"
          />
          {items.map((item, indice) => {
            const y = 16 + indice * altoFila;
            const valor = usaHoras
              ? Number(item.horas) || 0
              : Number(item.total ?? item.valor) || 0;
            const ancho = (valor / maximo) * anchoBarra;
            const etiqueta = usaHoras
              ? `${numero.format(item.horas)} h · ${item.duracion}`
              : `${item.total ?? item.valor} ${grafico.unidad}`;
            return (
              <g key={item.clave}>
                <title>{`${item.etiqueta}: ${etiqueta}`}</title>
                <text x="0" y={y + 11} className="grafico-etiqueta">
                  {recortar(item.etiqueta, 40)}
                </text>
                <rect
                  x={anchoEtiqueta}
                  y={y + 2}
                  width={ancho}
                  height="12"
                  fill={item.color || (usaHoras ? "#1d4ed8" : "#64748b")}
                />
                <text x={anchoEtiqueta + anchoBarra + 8} y={y + 11} className="grafico-valor">
                  {etiqueta}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      {grafico.nota && <p className="grafico-nota">{grafico.nota}</p>}
    </figure>
  );
}

export function GraficosReporte({ seleccion = [] }) {
  if (!seleccion || seleccion.length === 0) return null;
  return (
    <section className="reporte-graficos" aria-label="Gráficos del reporte">
      {seleccion.map((grafico) => {
        if (grafico.id === "dona_estados") {
          return <GraficoDona key={grafico.id} grafico={grafico} />;
        }
        if (
          grafico.id === "barras_computadora"
          || grafico.id === "barras_intervalos"
          || (grafico.id === "barras_dimension" && grafico.unidad === "horas")
        ) {
          return <GraficoBarras key={grafico.id} grafico={grafico} />;
        }
        return <GraficoBarrasAgrupadas key={grafico.id} grafico={grafico} />;
      })}
    </section>
  );
}
