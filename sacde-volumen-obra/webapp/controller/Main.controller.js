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
    "sacde/volumen/obra/model/detalle",
    "sacde/volumen/obra/service/Service"
], (Controller, HashChanger, JSONModel, MessageBox, SelectDialog, StandardListItem, Spreadsheet, exportLibrary, formatter, detalle, Service) => {
    "use strict";

    const EdmType = exportLibrary.EdmType;

    // Tarjeta (tipo) → pestaña que abre.
    const TAB_POR_TIPO = { PROVISION: "provisiones", REIMPUTACION: "reimputaciones", NOMINA: "nomina" };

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
                // Pestañas: obras | provisiones | reimputaciones | nomina. Siempre
                // visibles; el filtro Tipo solo afecta al agrupado por obra.
                tab: "obras",
                // Las tablas por documento muestran la columna Obra (en el detalle de
                // una obra no hace falta).
                conObra: true,
                provisiones: detalle.vacio(),
                reimputaciones: detalle.vacio(),
                nomina: detalle.vacio()
            }), "vista");
            // Filtros en cliente de cada pestaña por documento. Se mantienen entre
            // búsquedas y se vuelven a aplicar al cargar.
            this.getView().setModel(new JSONModel(this._filtrosVacios()), "fil");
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

        _filtrosVacios() {
            return {
                provisiones: { nroSolicitud: "", docFI: "" },
                reimputaciones: { nroSolicitud: "", docFI: "" },
                nomina: { empleado: "", objetoActual: "", objetoSugerido: "", solicitante: "" }
            };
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

        // Cada tarjeta abre la pestaña de su tipo y filtra el agrupado por obra por
        // ese tipo. La de Obras vuelve al agrupado con todos los tipos.
        onKpiPress(oEvent) {
            const sTipo = oEvent.getSource().data("tipo");
            this.getView().getModel("vista").setProperty("/tab", TAB_POR_TIPO[sTipo] || "obras");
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

        // Carga el agrupado por obra, los totales de las tarjetas y las tres
        // pestañas por documento, todo con la misma búsqueda (así los contadores de
        // las pestañas están desde el principio).
        async _cargar() {
            const oVista = this.getView().getModel("vista");
            const oFiltros = { ...this.getOwnerComponent().getModel("filtros").getData() };
            this._cargarDetalles(oFiltros);
            oVista.setProperty("/busy", true);
            try {
                // Las tarjetas muestran siempre los tres tipos: si la búsqueda filtra por
                // Tipo, los totales salen de una consulta aparte sin ese filtro (si no,
                // al elegir una tarjeta las otras quedaban en 0).
                const [aObras, aTodas] = await Promise.all([
                    Service.getVolumen(oFiltros),
                    oFiltros.tipo ? Service.getVolumen({ ...oFiltros, tipo: "" }) : null
                ]);
                const aTotales = aTodas || aObras;
                oVista.setProperty("/obras", aObras);
                oVista.setProperty("/totales", this._totales(aTotales));
                oVista.setProperty("/maxVolumen",
                    Math.max(0, ...aObras.map(o => (o.importeProvisionado || 0) + (o.importeReimputado || 0))));
                oVista.setProperty("/haySinObra", aTotales.some(o => !o.centroLogistico));
                oVista.setProperty("/hayOtrasMonedas", aTotales.some(o => o.moneda && o.moneda !== "ARS"));
            } catch (e) {
                oVista.setProperty("/obras", []);
                oVista.setProperty("/totales", this._totales([]));
                MessageBox.error(e.message);
            } finally {
                oVista.setProperty("/busy", false);
            }
        },

        // Provisiones, reimputaciones y nómina del período, una fila por documento,
        // sin agrupar por obra. Respetan obra y tipo de centro; no el filtro Tipo.
        _cargarDetalles(oFiltros) {
            const oVista = this.getView().getModel("vista");
            const oParams = {
                centro: oFiltros.centro || undefined,
                desde: oFiltros.desde,
                hasta: oFiltros.hasta,
                tipoCentro: oFiltros.tipoCentro
            };
            // Si se lanza otra búsqueda antes de que termine esta, se descarta la vieja.
            const iCarga = this._iCarga = (this._iCarga || 0) + 1;
            detalle.TABS.forEach(async sTab => {
                oVista.setProperty(`/${sTab}`, { ...detalle.vacio(), busy: true });
                try {
                    const { filas, total } = await Service.getDetalle(detalle.ENTIDADES[sTab], oParams);
                    if (iCarga !== this._iCarga) { return; }
                    oVista.setProperty(`/${sTab}`, {
                        filas,
                        visibles: filas,
                        total,
                        aviso: total > filas.length ? this._texto("topeAlcanzado", [filas.length, total]) : "",
                        busy: false
                    });
                    this._aplicarFiltros();
                } catch (e) {
                    if (iCarga !== this._iCarga) { return; }
                    oVista.setProperty(`/${sTab}/busy`, false);
                    oVista.setProperty(`/${sTab}/aviso`, e.message);
                }
            });
        },

        onFiltroChange() {
            this._aplicarFiltros();
        },

        onLimpiarFiltros(oEvent) {
            const sTab = oEvent.getSource().data("tipo");
            this.getView().getModel("fil").setProperty(`/${sTab}`, this._filtrosVacios()[sTab]);
            this._aplicarFiltros();
        },

        _aplicarFiltros() {
            detalle.filtrar(this.getView().getModel("vista"), this.getView().getModel("fil").getData());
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

        // Exporta lo que se está viendo: el listado (filtrado) de la pestaña activa,
        // o el agrupado por obra.
        onExportar() {
            const oFiltros = this.getOwnerComponent().getModel("filtros").getData();
            const sTab = this.getView().getModel("vista").getProperty("/tab");
            if (sTab !== "obras") {
                detalle.exportar(sTab, this.getView().getModel("vista").getProperty(`/${sTab}/visibles`),
                    k => this._texto(k), `${detalle.ENTIDADES[sTab]}_${oFiltros.desde || ""}_${oFiltros.hasta || ""}.xlsx`);
                return;
            }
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
