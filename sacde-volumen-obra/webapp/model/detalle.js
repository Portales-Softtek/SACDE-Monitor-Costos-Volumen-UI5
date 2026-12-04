sap.ui.define([
    "sap/ui/export/Spreadsheet",
    "sap/ui/export/library",
    "sacde/volumen/obra/model/formatter"
], (Spreadsheet, exportLibrary, formatter) => {
    "use strict";

    // Listados de provisiones, reimputaciones y nómina: los comparten la pantalla
    // principal (todas las obras) y el detalle de una obra. Las tablas están en
    // view/fragment/Tabla*.fragment.xml.

    const EdmType = exportLibrary.EdmType;

    const TABS = ["provisiones", "reimputaciones", "nomina"];
    // Pestaña → entidad del servicio /reporting.
    const ENTIDADES = { provisiones: "Provisiones", reimputaciones: "Reimputaciones", nomina: "Nomina" };

    const vacio = () => ({ filas: [], visibles: [], total: 0, aviso: "", busy: false });

    const _iso = d => d
        ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
        : null;
    const _contiene = (sValor, sBuscado) => !sBuscado
        || String(sValor ?? "").toLowerCase().includes(sBuscado.trim().toLowerCase());
    // El objeto CO es CeCo o PEP: el filtro busca en los dos.
    const _objeto = (sCeco, sPep, sBuscado) => _contiene(sCeco, sBuscado) || _contiene(sPep, sBuscado);

    const _COINCIDE = {
        provisiones: (f, oF) => (!oF.estado || f.estado === oF.estado)
            && _contiene(f.nroSolicitud, oF.nroSolicitud)
            && _contiene(f.pep, oF.pep)
            && _contiene(f.docSAP, oF.docFI)
            && _contiene(f.ordenCompra, oF.oc)
            && (_contiene(f.solicitante, oF.solicitante) || _contiene(f.nombreSolicitante, oF.solicitante)),
        reimputaciones: (f, oF) => _contiene(f.nroSolicitud, oF.nroSolicitud)
            && _objeto(f.cecoEmisor, f.pepEmisor, oF.emisor)
            && _objeto(f.cecoReceptor, f.pepReceptor, oF.receptor)
            && _contiene(f.docFI, oF.docFI)
            && _contiene(f.solicitante, oF.solicitante),
        nomina: (f, oF) => (!oF.estado || f.estado === oF.estado)
            && (_contiene(f.legajo, oF.empleado) || _contiene(f.nombreEmpleado, oF.empleado))
            // ceco / pep: actual o sugerido (detalle de obra)
            && (_contiene(f.cecoActual, oF.ceco) || _contiene(f.cecoSugerido, oF.ceco))
            && (_contiene(f.pepActual, oF.pep) || _contiene(f.pepSugerido, oF.pep))
            // objetoActual / objetoSugerido: CeCo o PEP de cada uno (pantalla principal)
            && _objeto(f.cecoActual, f.pepActual, oF.objetoActual)
            && _objeto(f.cecoSugerido, f.pepSugerido, oF.objetoSugerido)
            && _contiene(f.solicitante, oF.solicitante)
    };

    /**
     * ¿La fila pasa los filtros de su pestaña? Los filtros que una pantalla no
     * tiene vienen vacíos y no filtran.
     */
    function coincide(sTab, oFila, oF = {}) {
        const sFecha = String(oFila.fecha ?? "").slice(0, 10);
        const sDesde = _iso(oF.fechaDesde);
        const sHasta = _iso(oF.fechaHasta);
        if (sDesde && sFecha < sDesde) { return false; }
        if (sHasta && sFecha > sHasta) { return false; }
        return _COINCIDE[sTab] ? _COINCIDE[sTab](oFila, oF) : true;
    }

    // Recalcula /<tab>/visibles de cada pestaña con los filtros de oFil.
    function filtrar(oVista, oFil) {
        TABS.forEach(sTab => {
            const aFilas = oVista.getProperty(`/${sTab}/filas`) || [];
            oVista.setProperty(`/${sTab}/visibles`, aFilas.filter(oFila => coincide(sTab, oFila, oFil[sTab])));
        });
    }

    function _columnas(sTab, t) {
        const texto = (label, property) => ({ label, property, type: EdmType.String });
        const fecha = (label, property) => ({ label, property, type: EdmType.Date, inputFormat: "yyyy-mm-dd", format: "dd/mm/yyyy" });
        const importe = (label, property) => ({ label, property, type: EdmType.Number, scale: 2, delimiter: true });
        const obra = [texto(t("colObra"), "centroLogistico"), texto(t("colTipoCentro"), "tipoCentro")];

        if (sTab === "provisiones") {
            return [...obra, texto(t("colNroSolicitud"), "nroSolicitud"), fecha(t("colFecha"), "fecha"),
                texto(t("colCuenta"), "cuenta"), texto("Descripción cuenta", "descripcionCuenta"),
                texto("Tipo objeto CO", "objetoCoTipo"), texto(t("colObjetoCo"), "objetoCo"),
                texto("Orden de compra", "ordenCompra"), texto(t("colProveedor"), "proveedor"),
                texto("Nombre proveedor", "nombreProveedor"), importe(t("colImporte"), "importe"),
                texto("Moneda", "moneda"), texto(t("colDocSap"), "docSAP"), texto("Ejercicio", "ejercicioSAP"),
                texto("Documento reversión", "docReversion"), texto(t("colSolicitante"), "solicitante"),
                texto(t("colEstado"), "estado")];
        }
        if (sTab === "reimputaciones") {
            return [...obra, texto(t("colNroSolicitud"), "nroSolicitud"), fecha(t("colFecha"), "fecha"),
                texto(t("colDocOrigen"), "docOrigenBelnr"), texto("Posición", "docOrigenItem"),
                texto("Ejercicio", "docOrigenEjercicio"), texto("Elemento de coste", "elementoCosto"),
                texto(t("colEmisor"), "emisor"), texto(t("colReceptor"), "receptor"),
                texto(t("colObraDestino"), "centroLogisticoReceptor"), importe(t("colImporte"), "importe"),
                texto("Moneda", "moneda"), texto(t("colDocFI"), "docFI"),
                texto(t("colSolicitante"), "solicitante"), texto("Aprobador", "aprobador")];
        }
        return [...obra, fecha(t("colFechaEnvio"), "fecha"), texto(t("colLegajo"), "legajo"),
            texto(t("colEmpleado"), "nombreEmpleado"), texto(t("colObjetoActual"), "objetoActual"),
            texto(t("colObjetoSugerido"), "objetoSugerido"), texto(t("colMotivo"), "motivoSugerencia"),
            texto(t("colSolicitante"), "solicitante"), texto(t("colEstado"), "estado")];
    }

    // Exporta las filas visibles (ya filtradas) de una pestaña.
    function exportar(sTab, aFilas, t, sArchivo) {
        const oSheet = new Spreadsheet({
            workbook: { columns: _columnas(sTab, t) },
            dataSource: (aFilas || []).map(r => ({
                ...r,
                centroLogistico: formatter.obra(r.centroLogistico),
                tipoCentro: formatter.tipoCentroTexto(r.tipoCentro),
                objetoCo: formatter.objetoCo(r.ceco, r.pep),
                emisor: formatter.objetoCo(r.cecoEmisor, r.pepEmisor),
                receptor: formatter.objetoCo(r.cecoReceptor, r.pepReceptor),
                objetoActual: formatter.objetoCo(r.cecoActual, r.pepActual),
                objetoSugerido: formatter.objetoCo(r.cecoSugerido, r.pepSugerido)
            })),
            fileName: sArchivo
        });
        return oSheet.build().finally(() => oSheet.destroy());
    }

    return { TABS, ENTIDADES, vacio, coincide, filtrar, exportar };
});
