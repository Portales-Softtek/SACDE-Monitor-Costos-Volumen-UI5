sap.ui.define([], function () {
    "use strict";

    let _base = "/reporting/";

    // Tope de filas por pestaña. El volumen de una obra en un período es de
    // cientos; si se pasa, la vista avisa que hay más y conviene acotar fechas.
    const TOPE_DETALLE = 5000;

    // Obra "sin asignar": movimientos cuya obra todavía no se completó.
    const SIN_OBRA = "-";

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
    async function getVolumen({ desde, hasta, centro, tipo } = {}) {
        const sCentro = centro === SIN_OBRA ? "" : centro;
        const sUrl = `${_base}volumenPorObra(desde=${_fecha(desde)},hasta=${_fecha(hasta)},` +
            `centro=${_str(sCentro)},tipo=${_str(tipo)})`;
        let aFilas = (await _get(sUrl)).value || [];
        if (centro === SIN_OBRA) {
            aFilas = aFilas.filter(r => !r.centroLogistico);
        }
        return aFilas;
    }

    // Acción de Soporte: completa la obra de los registros pendientes (ver docs).
    async function completarObras() {
        const csrf = await _csrf();
        const response = await fetch(`${_base}completarObras`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json", "X-CSRF-Token": csrf },
            body: "{}"
        });
        if (response.status === 403) {
            throw new Error("No tiene el rol Soporte (SACDE-Monitor-Soporte).");
        }
        if (!response.ok) {
            throw await _error(response);
        }
        return response.json();
    }

    async function _csrf() {
        const response = await fetch(_base, { headers: { "X-CSRF-Token": "Fetch" } });
        return response.headers.get("X-CSRF-Token");
    }

    // Obras con movimientos, para el value help del filtro.
    async function getCentros() {
        const oData = await _get(`${_base}centrosLogisticos()`);
        return oData.value || [];
    }

    // Detalle de una obra: sEntidad = Provisiones | Reimputaciones | Nomina.
    async function getDetalle(sEntidad, { centro, desde, hasta }) {
        const aCond = [
            centro === SIN_OBRA ? "centroLogistico eq null" : `centroLogistico eq ${_str(centro)}`
        ];
        if (desde) { aCond.push(`fecha ge ${desde}`); }
        if (hasta) { aCond.push(`fecha le ${hasta}`); }
        const sUrl = `${_base}${sEntidad}?$count=true&$top=${TOPE_DETALLE}` +
            `&$orderby=fecha desc&$filter=${encodeURIComponent(aCond.join(" and "))}`;
        const oData = await _get(sUrl);
        return { filas: oData.value || [], total: oData["@odata.count"] ?? (oData.value || []).length };
    }

    return {
        SIN_OBRA,
        TOPE_DETALLE,
        init(sBase) { _base = sBase; },
        getVolumen,
        getCentros,
        completarObras,
        getDetalle
    };
});
