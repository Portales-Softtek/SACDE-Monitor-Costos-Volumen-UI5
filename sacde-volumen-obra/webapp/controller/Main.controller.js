sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/core/routing/HashChanger",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/m/SelectDialog",
    "sap/m/StandardListItem",
    "sap/ui/export/Spreadsheet",
    "sap/ui/export/library",
    "sacde/volumen/obra/model/formatter",
    "sacde/volumen/obra/service/Service"
], (Controller, HashChanger, JSONModel, MessageBox, SelectDialog, StandardListItem, Spreadsheet, exportLibrary, formatter, Service) => {
    "use strict";

    const EdmType = exportLibrary.EdmType;

    return Controller.extend("sacde.volumen.obra.controller.Main", {
        formatter,

        onInit() {
            this.getView().setModel(new JSONModel({
                busy: false,
                obras: [],
                totales: {},
                maxVolumen: 0,
                haySinObra: false,
                hayOtrasMonedas: false,
                tab: "obras",
                // La pestaña «Reimputaciones por documento» solo se ve con la búsqueda
                // por Tipo = Reimputaciones (filtro o tarjeta).
                verDocumentos: false,
                // Reimputaciones por documento: se cargan con la búsqueda por Reimputaciones.
                documentos: this._documentosVacio(),
                // Filtros en cliente de la pestaña por documento. Se mantienen entre
                // búsquedas y se vuelven a aplicar al cargar.
                filtroDocumentos: { nroSolicitud: "", docFI: "" }
            }), "vista");
            this.getOwnerComponent().getRouter().getRoute("main")
                .attachPatternMatched(this._onRuta, this);
        },

        _onRuta(oEvent) {
            this.getOwnerComponent().filtrosDesdeQuery(oEvent.getParameter("arguments")["?query"]);
            this._cargar();
        },

        onBuscar() {
            const oFiltros = this.getOwnerComponent().getModel("filtros");
            const { desde, hasta } = oFiltros.getData();
            if (desde && hasta && desde > hasta) {
                MessageBox.warning(this._texto("errorFechas"));
                return;
            }
            oFiltros.setProperty("/centro", (oFiltros.getProperty("/centro") || "").trim().toUpperCase());
            // Deja los filtros en la URL (sin sumar historial). Si la URL cambia, la
            // ruta recarga sola; si es la misma búsqueda, se recarga acá.
            const sAntes = HashChanger.getInstance().getHash();
            this.getOwnerComponent().getRouter().navTo("main",
                { "?query": this.getOwnerComponent().queryDeFiltros() }, true);
            if (HashChanger.getInstance().getHash() === sAntes) {
                this._cargar();
            }
        },

        _documentosVacio() {
            return { filas: [], visibles: [], total: 0, aviso: "", busy: false, cargado: false };
        },

        // Value help de Obra: lista de centros logísticos con movimientos.
        async onObraVH() {
            const oFiltros = this.getOwnerComponent().getModel("filtros");
            if (!this._oDialogObra) {
                this._oDialogObra = new SelectDialog({
                    title: this._texto("obraVHTitulo"),
                    noDataText: this._texto("obraVHSinDatos"),
                    search: oEvent => this._filtrarObras(oEvent.getParameter("value")),
                    confirm: oEvent => {
                        const oItem = oEvent.getParameter("selectedItem");
                        oFiltros.setProperty("/centro", oItem ? oItem.getTitle() : "");
                    }
                });
                this.getView().addDependent(this._oDialogObra);
            }
            this._oDialogObra.open();
            // La lista depende del tipo de centro elegido (obras, sede o todos).
            const sTipoCentro = oFiltros.getProperty("/tipoCentro");
            if (!this._centros || this._centrosTipo !== sTipoCentro) {
                this._oDialogObra.setBusy(true);
                try {
                    this._centros = await Service.getCentros(sTipoCentro);
                    this._centrosTipo = sTipoCentro;
                    this._filtrarObras("");
                } catch (e) {
                    MessageBox.error(e.message);
                } finally {
                    this._oDialogObra.setBusy(false);
                }
            } else {
                this._filtrarObras("");
            }
        },

        _filtrarObras(sTexto) {
            const sBuscado = (sTexto || "").toUpperCase();
            this._oDialogObra.removeAllItems();
            (this._centros || [])
                .filter(sCentro => sCentro.toUpperCase().includes(sBuscado))
                .forEach(sCentro => this._oDialogObra.addItem(new StandardListItem({ title: sCentro })));
        },

        // Las tarjetas filtran por tipo.
        onKpiPress(oEvent) {
            const sTipo = oEvent.getSource().data("tipo");
            this.getOwnerComponent().getModel("filtros").setProperty("/tipo", sTipo);
            this.onBuscar();
        },

        onObraPress(oEvent) {
            const oObra = oEvent.getSource().getBindingContext("vista").getObject();
            const oQuery = this.getOwnerComponent().queryDeFiltros();
            delete oQuery.centro;
            // Un mismo centro puede tener una fila de obra y otra de sede: el detalle
            // muestra la que se eligió.
            oQuery.tipoCentro = oObra.tipoCentro || "OBRA";
            this.getOwnerComponent().getRouter().navTo("obra", {
                centro: oObra.centroLogistico || Service.SIN_OBRA,
                "?query": oQuery
            });
        },

        async _cargar() {
            const oVista = this.getView().getModel("vista");
            // Se mira el tipo de la búsqueda aplicada, no el del combo mientras se edita.
            const bVerDocumentos = this.getOwnerComponent().getModel("filtros").getProperty("/tipo") === "REIMPUTACION";
            oVista.setProperty("/verDocumentos", bVerDocumentos);
            if (!bVerDocumentos) {
                oVista.setProperty("/tab", "obras");
            }
            oVista.setProperty("/documentos", this._documentosVacio());
            // Se carga junto con la búsqueda (no al abrir la pestaña) para que el
            // contador de la pestaña muestre el total desde el principio.
            if (bVerDocumentos) {
                this._cargarDocumentos();
            }
            oVista.setProperty("/busy", true);
            try {
                const aObras = await Service.getVolumen(this.getOwnerComponent().getModel("filtros").getData());
                oVista.setProperty("/obras", aObras);
                oVista.setProperty("/totales", this._totales(aObras));
                oVista.setProperty("/maxVolumen",
                    Math.max(0, ...aObras.map(o => (o.importeProvisionado || 0) + (o.importeReimputado || 0))));
                oVista.setProperty("/haySinObra", aObras.some(o => !o.centroLogistico));
                oVista.setProperty("/hayOtrasMonedas", aObras.some(o => o.moneda && o.moneda !== "ARS"));
            } catch (e) {
                oVista.setProperty("/obras", []);
                oVista.setProperty("/totales", this._totales([]));
                MessageBox.error(e.message);
            } finally {
                oVista.setProperty("/busy", false);
            }
        },

        // Respaldo: normalmente ya se cargó con la búsqueda; si falló, se reintenta
        // al abrir la pestaña (sin duplicar una carga en curso).
        onTabSelect(oEvent) {
            const oDocs = this.getView().getModel("vista").getProperty("/documentos");
            if (oEvent.getParameter("key") === "documentos" && !oDocs.cargado && !oDocs.busy) {
                this._cargarDocumentos();
            }
        },

        // Todas las reimputaciones del período, una fila por documento, sin agrupar
        // por obra. Respeta los filtros de arriba (obra y tipo de centro).
        async _cargarDocumentos() {
            const oVista = this.getView().getModel("vista");
            const oFiltros = this.getOwnerComponent().getModel("filtros").getData();
            oVista.setProperty("/documentos/busy", true);
            try {
                const { filas, total } = await Service.getDetalle("Reimputaciones", {
                    centro: oFiltros.centro || undefined,
                    desde: oFiltros.desde,
                    hasta: oFiltros.hasta,
                    tipoCentro: oFiltros.tipoCentro
                });
                oVista.setProperty("/documentos", {
                    filas,
                    visibles: filas,
                    total,
                    aviso: total > filas.length ? this._texto("topeAlcanzado", [filas.length, total]) : "",
                    busy: false,
                    cargado: true
                });
                this._filtrarDocumentos();
            } catch (e) {
                oVista.setProperty("/documentos/busy", false);
                MessageBox.error(e.message);
            }
        },

        onFiltroDocumentos() {
            this._filtrarDocumentos();
        },

        onLimpiarFiltroDocumentos() {
            this.getView().getModel("vista").setProperty("/filtroDocumentos", { nroSolicitud: "", docFI: "" });
            this._filtrarDocumentos();
        },

        _filtrarDocumentos() {
            const oVista = this.getView().getModel("vista");
            const { nroSolicitud, docFI } = oVista.getProperty("/filtroDocumentos");
            const contiene = (sValor, sBuscado) => !sBuscado
                || String(sValor ?? "").toLowerCase().includes(sBuscado.trim().toLowerCase());
            oVista.setProperty("/documentos/visibles", (oVista.getProperty("/documentos/filas") || [])
                .filter(r => contiene(r.nroSolicitud, nroSolicitud) && contiene(r.docFI, docFI)));
        },

        onExportarDocumentos() {
            const oFiltros = this.getOwnerComponent().getModel("filtros").getData();
            const texto = (label, property) => ({ label, property, type: EdmType.String });
            const aFilas = this.getView().getModel("vista").getProperty("/documentos/visibles").map(r => ({
                ...r,
                centroLogistico: formatter.obra(r.centroLogistico),
                tipoCentro: formatter.tipoCentroTexto(r.tipoCentro),
                emisor: formatter.objetoCo(r.cecoEmisor, r.pepEmisor),
                receptor: formatter.objetoCo(r.cecoReceptor, r.pepReceptor)
            }));
            const oSheet = new Spreadsheet({
                workbook: {
                    columns: [
                        texto(this._texto("colNroSolicitud"), "nroSolicitud"),
                        { label: this._texto("colFecha"), property: "fecha", type: EdmType.Date, inputFormat: "yyyy-mm-dd", format: "dd/mm/yyyy" },
                        texto(this._texto("colDocOrigen"), "docOrigenBelnr"), texto("Posición", "docOrigenItem"),
                        texto("Ejercicio", "docOrigenEjercicio"), texto("Elemento de coste", "elementoCosto"),
                        texto(this._texto("colObraOrigen"), "centroLogistico"), texto(this._texto("colTipoCentro"), "tipoCentro"),
                        texto(this._texto("colEmisor"), "emisor"), texto(this._texto("colReceptor"), "receptor"),
                        texto(this._texto("colObraDestino"), "centroLogisticoReceptor"),
                        { label: this._texto("colImporte"), property: "importe", type: EdmType.Number, scale: 2, delimiter: true },
                        texto("Moneda", "moneda"), texto(this._texto("colDocFI"), "docFI"),
                        texto(this._texto("colSolicitante"), "solicitante"), texto("Aprobador", "aprobador")
                    ]
                },
                dataSource: aFilas,
                fileName: `Reimputaciones_por_documento_${oFiltros.desde || ""}_${oFiltros.hasta || ""}.xlsx`
            });
            oSheet.build().finally(() => oSheet.destroy());
        },

        // Totales de las tarjetas. Los importes suman solo ARS: sumar monedas
        // distintas no tiene sentido (el aviso de la vista lo explica).
        _totales(aObras) {
            const t = { provisiones: 0, importeProvisionado: 0, reimputaciones: 0, importeReimputado: 0, nomina: 0 };
            const oObras = new Set();
            aObras.forEach(o => {
                t.provisiones += o.provisiones;
                t.reimputaciones += o.reimputaciones;
                t.nomina += o.nomina;
                if (!o.moneda || o.moneda === "ARS") {
                    t.importeProvisionado += Number(o.importeProvisionado) || 0;
                    t.importeReimputado += Number(o.importeReimputado) || 0;
                }
                if (o.centroLogistico) { oObras.add(o.centroLogistico); }
            });
            t.obras = oObras.size;
            t.importeProvisionadoTexto = formatter.importeCorto(t.importeProvisionado);
            t.importeReimputadoTexto = formatter.importeCorto(t.importeReimputado);
            return t;
        },

        tituloTabla(aObras) {
            return this._texto("porObra", [(aObras || []).length]);
        },

        // Exporta lo que se está viendo: con la pestaña «Reimputaciones por
        // documento» activa, el listado de reimputaciones; si no, el agrupado por obra.
        onExportar() {
            if (this.getView().getModel("vista").getProperty("/tab") === "documentos") {
                this.onExportarDocumentos();
                return;
            }
            const oFiltros = this.getOwnerComponent().getModel("filtros").getData();
            const aFilas = this.getView().getModel("vista").getProperty("/obras")
                .map(o => ({ ...o, centroLogistico: formatter.obra(o.centroLogistico), tipoCentro: formatter.tipoCentroTexto(o.tipoCentro) }));
            const oSheet = new Spreadsheet({
                workbook: {
                    columns: [
                        { label: this._texto("colObra"), property: "centroLogistico", type: EdmType.String },
                        { label: this._texto("colTipoCentro"), property: "tipoCentro", type: EdmType.String },
                        { label: "Moneda", property: "moneda", type: EdmType.String },
                        { label: this._texto("colReimputaciones"), property: "reimputaciones", type: EdmType.Number },
                        { label: this._texto("colImporteReimputado"), property: "importeReimputado", type: EdmType.Number, scale: 2, delimiter: true },
                        { label: this._texto("colProvisiones"), property: "provisiones", type: EdmType.Number },
                        { label: this._texto("colImporteProvisionado"), property: "importeProvisionado", type: EdmType.Number, scale: 2, delimiter: true },
                        { label: this._texto("colNomina"), property: "nomina", type: EdmType.Number }
                    ]
                },
                dataSource: aFilas,
                fileName: `Volumen_por_obra_${oFiltros.desde || ""}_${oFiltros.hasta || ""}.xlsx`
            });
            oSheet.build().finally(() => oSheet.destroy());
        },

        _texto(sClave, aArgs) {
            return this.getOwnerComponent().getModel("i18n").getResourceBundle().getText(sClave, aArgs);
        }
    });
});
