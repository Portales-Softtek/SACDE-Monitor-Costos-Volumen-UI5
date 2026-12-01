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
                // TEMPORAL: el botón Completar obras queda visible hasta probar con el rol Soporte.
                esSoporte: true
            }), "vista");
            this.getOwnerComponent().getRouter().getRoute("main")
                .attachPatternMatched(this._onRuta, this);
            // Requisito final (cuando exista el rol): ocultar el botón si el usuario no es Soporte.
            // this._verificarSoporte();
        },

        // async _verificarSoporte() {
        //     const oUser = await fetch("/user-api/currentUser").then(r => r.json());
        //     const bEsSoporte = (oUser.scopes || []).some(s => s.endsWith(".Soporte"));
        //     this.getView().getModel("vista").setProperty("/esSoporte", bEsSoporte);
        // },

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

        // Completa la obra de los registros pendientes (acción de Soporte, puede tardar).
        onCompletarObras() {
            MessageBox.confirm(this._texto("completarObrasConfirm"), {
                onClose: async sAccion => {
                    if (sAccion !== MessageBox.Action.OK) { return; }
                    const oVista = this.getView().getModel("vista");
                    oVista.setProperty("/busy", true);
                    try {
                        const r = await Service.completarObras();
                        const sSinResolver = (r.objetosSinResolver || []).join(", ") || "-";
                        MessageBox.information(this._texto("completarObrasResultado",
                            [r.provisiones, r.reimputaciones, r.reimputacionesReceptor, r.nomina, sSinResolver]));
                        this._centros = null;
                        await this._cargar();
                    } catch (e) {
                        MessageBox.error(e.message);
                    } finally {
                        oVista.setProperty("/busy", false);
                    }
                }
            });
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
            if (!this._centros) {
                this._oDialogObra.setBusy(true);
                try {
                    this._centros = await Service.getCentros();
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
            this.getOwnerComponent().getRouter().navTo("obra", {
                centro: oObra.centroLogistico || Service.SIN_OBRA,
                "?query": oQuery
            });
        },

        async _cargar() {
            const oVista = this.getView().getModel("vista");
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

        onExportar() {
            const oFiltros = this.getOwnerComponent().getModel("filtros").getData();
            const aFilas = this.getView().getModel("vista").getProperty("/obras")
                .map(o => ({ ...o, centroLogistico: formatter.obra(o.centroLogistico) }));
            const oSheet = new Spreadsheet({
                workbook: {
                    columns: [
                        { label: this._texto("colObra"), property: "centroLogistico", type: EdmType.String },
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
