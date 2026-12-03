sap.ui.define([
    "sap/ui/core/format/NumberFormat",
    "sap/ui/core/format/DateFormat"
], (NumberFormat, DateFormat) => {
    "use strict";

    const _importe = NumberFormat.getFloatInstance({ minFractionDigits: 2, maxFractionDigits: 2, groupingEnabled: true });
    const _corto = NumberFormat.getFloatInstance({ style: "short", maxFractionDigits: 1, shortRefNumber: 1e6 });
    const _entero = NumberFormat.getIntegerInstance({ groupingEnabled: true });
    const _fechaOut = DateFormat.getDateInstance({ pattern: "dd/MM/yyyy" });
    const _fechaIn = DateFormat.getDateInstance({ pattern: "yyyy-MM-dd" });

    return {
        importe(v) {
            return v === null || v === undefined ? "" : _importe.format(Number(v));
        },

        // 158.300.000 → "158,3 M"
        importeCorto(v) {
            return _corto.format(Number(v) || 0);
        },

        entero(v) {
            return _entero.format(Number(v) || 0);
        },

        fecha(s) {
            if (!s) { return ""; }
            const d = _fechaIn.parse(String(s).slice(0, 10));
            return d ? _fechaOut.format(d) : s;
        },

        obra(sCentro) {
            return sCentro && sCentro !== "-" ? sCentro : "Sin obra asignada";
        },

        objetoCo(sCeco, sPep) {
            return sCeco || sPep || "";
        },

        estadoState(sEstado) {
            switch (sEstado) {
                case "Aprobado": return "Success";
                case "Revertida": return "Warning";
                case "Enviado a SAP": return "Information";
                default: return "None";
            }
        },

        estadoTexto(sEstado) {
            return sEstado === "Aprobado" ? "Contabilizada" : sEstado;
        },

        // OBRA | SEDE (CeCo del ABM SEDE)
        tipoCentroTexto(sTipo) {
            return sTipo === "SEDE" ? "Sede" : "Obra";
        },

        tipoCentroState(sTipo) {
            return sTipo === "SEDE" ? "Indication05" : "None";
        }
    };
});
