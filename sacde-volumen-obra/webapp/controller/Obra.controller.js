sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/core/routing/History",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/ui/export/Spreadsheet",
    "sap/ui/export/library",
    "sacde/volumen/obra/model/formatter",
    "sacde/volumen/obra/service/Service"
], (Controller, History, JSONModel, MessageBox, Spreadsheet, exportLibrary, formatter, Service) => {
    "use strict";

    const EdmType = exportLibrary.EdmType;

    // Pestaña → entidad del servicio /reporting.
    const ENTIDADES = { provisiones: "Provisiones", reimputaciones: "Reimputaciones", nomina: "Nomina" };
    const TAB_POR_TIPO = { PROVISION: "PROVISION", REIMPUTACION: "REIMPUTACION", NOMINA: "NOMINA" };

    const _vacio = () => ({ filas: [], visibles: [], total: 0, aviso: "" });

    return Controller.extend("sacde.volumen.obra.controller.Obra", {
        formatter,

        onInit() {
            this.getView().setModel(new JSONModel({}), "vista");
            this.getView().setModel(new JSONModel(this._filtrosVacios()), "fil");
            this.getOwnerComponent().getRouter().getRoute("obra")
                .attachPatternMatched(this._onRuta, this);
        },

        _onRuta(oEvent) {
            const oArgs = oEvent.getParameter("arguments");
            const oQuery = oArgs["?query"] || {};
            // El período sale de la URL; si se entra por link sin query, el de la
            // pantalla principal.
            const oFiltrosApp = this.getOwnerComponent().getModel("filtros").getData();
            const oFiltros = {
                centro: oArgs.centro,
                desde: oQuery.desde || oFiltrosApp.desde,
                hasta: oQuery.hasta || oFiltrosApp.hasta,
                tipoCentro: oQuery.tipoCentro || oFiltrosApp.tipoCentro || "OBRA"
            };

            this.getView().getModel("vista").setData({
                busy: true,
                centro: oFiltros.centro,
                titulo: oFiltros.centro === Service.SIN_OBRA
                    ? formatter.obra(null)
                    : this._texto(oFiltros.tipoCentro === "SEDE" ? "obraTituloSede" : "obraTitulo", [oFiltros.centro]),
                periodoTexto: this._texto("periodo", [formatter.fecha(oFiltros.desde), formatter.fecha(oFiltros.hasta)]),
                tab: TAB_POR_TIPO[oQuery.tipo] || "REIMPUTACION",
                totales: {},
                provisiones: _vacio(),
                reimputaciones: _vacio(),
                nomina: _vacio()
            });
            this._filtros = oFiltros;
            this.getView().getModel("fil").setData(this._filtrosVacios());
            this._cargar(oFiltros);
        },

        // Las tres pestañas y los totales se cargan juntos: los contadores de las
        // pestañas tienen que estar desde el principio.
        async _cargar(oFiltros) {
            const oVista = this.getView().getModel("vista");
            try {
                const [aVolumen, ...aDetalles] = await Promise.all([
                    Service.getVolumen(oFiltros),
                    ...Object.values(ENTIDADES).map(sEntidad => Service.getDetalle(sEntidad, oFiltros))
                ]);
                oVista.setProperty("/totales", this._totales(aVolumen));
                Object.keys(ENTIDADES).forEach((sTab, i) => {
                    const { filas, total } = aDetalles[i];
                    oVista.setProperty("/" + sTab, {
                        filas,
                        visibles: filas,
                        total,
                        aviso: total > filas.length ? this._texto("topeAlcanzado", [filas.length, total]) : ""
                    });
                });
                this._aplicarFiltros();
            } catch (e) {
                MessageBox.error(e.message);
            } finally {
                oVista.setProperty("/busy", false);
            }
        },

        _filtrosVacios() {
            return {
                provisiones: { fechaDesde: null, fechaHasta: null, pep: "", docFI: "", oc: "", solicitante: "", estado: "" },
                reimputaciones: { nroSolicitud: "", fechaDesde: null, fechaHasta: null, emisor: "", receptor: "", docFI: "", solicitante: "" },
                nomina: { fechaDesde: null, fechaHasta: null, empleado: "", ceco: "", pep: "", solicitante: "", estado: "" }
            };
        },

        onFiltroChange() {
            this._aplicarFiltros();
        },

        onLimpiarFiltros(oEvent) {
            const sTab = oEvent.getSource().data("tipo");
            this.getView().getModel("fil").setProperty(`/${sTab}`, this._filtrosVacios()[sTab]);
            this._aplicarFiltros();
        },

        // Filtra en cliente las filas ya cargadas de cada pestaña, con los mismos
        // criterios que las apps de Provisiones, Reimputaciones y Nómina.
        _aplicarFiltros() {
            const oVista = this.getView().getModel("vista");
            const oFil = this.getView().getModel("fil").getData();
            ["provisiones", "reimputaciones", "nomina"].forEach(sTab => {
                const aFilas = oVista.getProperty(`/${sTab}/filas`) || [];
                oVista.setProperty(`/${sTab}/visibles`, aFilas.filter(oFila => this._coincide(sTab, oFila, oFil[sTab])));
            });
        },

        _coincide(sTab, oFila, oF) {
            const iso = d => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : null;
            const contiene = (sValor, sBuscado) => !sBuscado || String(sValor ?? "").toLowerCase().includes(sBuscado.trim().toLowerCase());
            const fecha = String(oFila.fecha ?? "").slice(0, 10);
            const desde = iso(oF.fechaDesde);
            const hasta = iso(oF.fechaHasta);
            if (desde && fecha < desde) { return false; }
            if (hasta && fecha > hasta) { return false; }

            switch (sTab) {
                case "provisiones":
                    return (!oF.estado || oFila.estado === oF.estado)
                        && contiene(oFila.pep, oF.pep)
                        && contiene(oFila.docSAP, oF.docFI)
                        && contiene(oFila.ordenCompra, oF.oc)
                        && (contiene(oFila.solicitante, oF.solicitante) || contiene(oFila.nombreSolicitante, oF.solicitante));
                case "reimputaciones":
                    return contiene(oFila.nroSolicitud, oF.nroSolicitud)
                        && (contiene(oFila.cecoEmisor, oF.emisor) || contiene(oFila.pepEmisor, oF.emisor))
                        && (contiene(oFila.cecoReceptor, oF.receptor) || contiene(oFila.pepReceptor, oF.receptor))
                        && contiene(oFila.docFI, oF.docFI)
                        && contiene(oFila.solicitante, oF.solicitante);
                case "nomina":
                    return (!oF.estado || oFila.estado === oF.estado)
                        && (contiene(oFila.legajo, oF.empleado) || contiene(oFila.nombreEmpleado, oF.empleado))
                        && (contiene(oFila.cecoActual, oF.ceco) || contiene(oFila.cecoSugerido, oF.ceco))
                        && (contiene(oFila.pepActual, oF.pep) || contiene(oFila.pepSugerido, oF.pep))
                        && contiene(oFila.solicitante, oF.solicitante);
                default:
                    return true;
            }
        },

        _totales(aVolumen) {
            return aVolumen.reduce((t, o) => {
                t.provisiones += o.provisiones;
                t.reimputaciones += o.reimputaciones;
                t.nomina += o.nomina;
                if (!o.moneda || o.moneda === "ARS") {
                    t.importeProvisionado += Number(o.importeProvisionado) || 0;
                    t.importeReimputado += Number(o.importeReimputado) || 0;
                }
                return t;
            }, { provisiones: 0, importeProvisionado: 0, reimputaciones: 0, importeReimputado: 0, nomina: 0 });
        },

        // Vuelve a la lista con los filtros con los que se entró (incluida la obra
        // si se había filtrado por una). Si no hay historial (link directo), arma la URL.
        onVolver() {
            if (History.getInstance().getPreviousHash() !== undefined) {
                window.history.go(-1);
                return;
            }
            this.getOwnerComponent().getRouter().navTo("main",
                { "?query": { desde: this._filtros.desde, hasta: this._filtros.hasta, tipoCentro: this._filtros.tipoCentro } }, true);
        },

        onExportar(oEvent) {
            const sTab = oEvent.getSource().data("tipo");
            const aFilas = this.getView().getModel("vista").getProperty(`/${sTab}/visibles`) || [];
            const sObra = formatter.obra(this._filtros.centro).replace(/\s+/g, "_");
            const oSheet = new Spreadsheet({
                workbook: { columns: this._columnasExcel(sTab) },
                dataSource: aFilas.map(r => ({
                    ...r,
                    objetoCo: formatter.objetoCo(r.ceco, r.pep),
                    emisor: formatter.objetoCo(r.cecoEmisor, r.pepEmisor),
                    receptor: formatter.objetoCo(r.cecoReceptor, r.pepReceptor),
                    objetoActual: formatter.objetoCo(r.cecoActual, r.pepActual),
                    objetoSugerido: formatter.objetoCo(r.cecoSugerido, r.pepSugerido)
                })),
                fileName: `${ENTIDADES[sTab]}_obra_${sObra}_${this._filtros.desde}_${this._filtros.hasta}.xlsx`
            });
            oSheet.build().finally(() => oSheet.destroy());
        },

        _columnasExcel(sTab) {
            const t = k => this._texto(k);
            const texto = (label, property) => ({ label, property, type: EdmType.String });
            const fecha = (label, property) => ({ label, property, type: EdmType.Date, inputFormat: "yyyy-mm-dd", format: "dd/mm/yyyy" });
            const importe = (label, property) => ({ label, property, type: EdmType.Number, scale: 2, delimiter: true });
            const obra = texto(t("colObra"), "centroLogistico");

            if (sTab === "provisiones") {
                return [obra, texto(t("colNroSolicitud"), "nroSolicitud"), fecha(t("colFecha"), "fecha"),
                    texto(t("colCuenta"), "cuenta"), texto("Descripción cuenta", "descripcionCuenta"),
                    texto("Tipo objeto CO", "objetoCoTipo"), texto(t("colObjetoCo"), "objetoCo"),
                    texto("Orden de compra", "ordenCompra"), texto(t("colProveedor"), "proveedor"),
                    texto("Nombre proveedor", "nombreProveedor"), importe(t("colImporte"), "importe"),
                    texto("Moneda", "moneda"), texto(t("colDocSap"), "docSAP"), texto("Ejercicio", "ejercicioSAP"),
                    texto("Documento reversión", "docReversion"), texto(t("colSolicitante"), "solicitante"),
                    texto(t("colEstado"), "estado")];
            }
            if (sTab === "reimputaciones") {
                return [obra, texto(t("colNroSolicitud"), "nroSolicitud"), fecha(t("colFecha"), "fecha"),
                    texto(t("colDocOrigen"), "docOrigenBelnr"), texto("Posición", "docOrigenItem"),
                    texto("Ejercicio", "docOrigenEjercicio"), texto("Elemento de coste", "elementoCosto"),
                    texto(t("colEmisor"), "emisor"), texto(t("colReceptor"), "receptor"),
                    texto(t("colObraDestino"), "centroLogisticoReceptor"), importe(t("colImporte"), "importe"),
                    texto("Moneda", "moneda"), texto(t("colDocFI"), "docFI"),
                    texto(t("colSolicitante"), "solicitante"), texto("Aprobador", "aprobador")];
            }
            return [obra, fecha(t("colFechaEnvio"), "fecha"), texto(t("colLegajo"), "legajo"),
                texto(t("colEmpleado"), "nombreEmpleado"), texto(t("colObjetoActual"), "objetoActual"),
                texto(t("colObjetoSugerido"), "objetoSugerido"), texto(t("colMotivo"), "motivoSugerencia"),
                texto(t("colSolicitante"), "solicitante"), texto(t("colEstado"), "estado")];
        },

        _texto(sClave, aArgs) {
            return this.getOwnerComponent().getModel("i18n").getResourceBundle().getText(sClave, aArgs);
        }
    });
});
