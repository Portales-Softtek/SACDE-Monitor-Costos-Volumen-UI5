sap.ui.define([], function () {
    "use strict";

    let _base = "/reporting/";

    // Tope de filas por pestaña. El volumen de una obra en un período es de
    // cientos; si se pasa, la vista avisa que hay más y conviene acotar fechas.
    const TOPE_DETALLE = 5000;

    // Obra "sin asignar": movimientos sin obra en el maestro de SAP ni guardada.
    const SIN_OBRA = "-";

    // tipoCentro de la app → parámetro del servicio. TODOS = sin filtro.
    const _tipoCentro = s => (s && s !== "TODOS" ? s : "");

    async function _get(sUrl) {
        const response = await fetch(sUrl, { headers: { Accept: "application/json" } });
        if (!response.ok) {
            throw await _error(response);
        }
        return response.json();
    }

    async function _error(response) {
        const sTexto = await response.text();
        let sMensaje = sTexto;
        try {
            const oJson = JSON.parse(sTexto);
            sMensaje = oJson?.error?.message ?? sTexto;
        } catch (e) {
            // cuerpo no JSON: se usa el texto
        }
        if (response.status === 403) {
            sMensaje = "No tiene el rol de consulta Reporting (role collection SACDE-Monitor-Reporting).";
        }
        return new Error(`HTTP ${response.status}: ${sMensaje}`);
    }

    const _str = s => s ? `'${String(s).replace(/'/g, "''")}'` : "null";
    const _fecha = s => s || "null";

    // Totales por obra. centro "-" = movimientos sin obra.
    async function getVolumen({ desde, hasta, centro, tipo, tipoCentro } = {}) {
        const sCentro = centro === SIN_OBRA ? "" : centro;
        const sUrl = `${_base}volumenPorObra(desde=${_fecha(desde)},hasta=${_fecha(hasta)},` +
            `centro=${_str(sCentro)},tipo=${_str(tipo)},tipoCentro=${_str(_tipoCentro(tipoCentro))})`;
        let aFilas = (await _get(sUrl)).value || [];
        if (centro === SIN_OBRA) {
            aFilas = aFilas.filter(r => !r.centroLogistico);
        }
        return aFilas;
    }

    // Obras con movimientos, para el value help del filtro.
    async function getCentros(tipoCentro) {
        const oData = await _get(`${_base}centrosLogisticos(tipoCentro=${_str(_tipoCentro(tipoCentro))})`);
        return oData.value || [];
    }

    // Detalle: sEntidad = Provisiones | Reimputaciones | Nomina. Sin centro = todas
    // las obras (pestaña «por documento»); "-" = sin obra.
    async function getDetalle(sEntidad, { centro, desde, hasta, tipoCentro }) {
        const aCond = [];
        if (centro === SIN_OBRA) {
            aCond.push("centroLogistico eq null");
        } else if (centro) {
            aCond.push(`centroLogistico eq ${_str(centro)}`);
        }
        if (_tipoCentro(tipoCentro)) { aCond.push(`tipoCentro eq ${_str(_tipoCentro(tipoCentro))}`); }
        if (desde) { aCond.push(`fecha ge ${desde}`); }
        if (hasta) { aCond.push(`fecha le ${hasta}`); }
        const sFiltro = aCond.length ? `&$filter=${encodeURIComponent(aCond.join(" and "))}` : "";
        const sUrl = `${_base}${sEntidad}?$count=true&$top=${TOPE_DETALLE}&$orderby=fecha desc${sFiltro}`;
        const oData = await _get(sUrl);
        return { filas: oData.value || [], total: oData["@odata.count"] ?? (oData.value || []).length };
    }

    return {
        SIN_OBRA,
        TOPE_DETALLE,
        init(sBase) { _base = sBase; },
        getVolumen,
        getCentros,
        getDetalle
    };
});
