sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/core/routing/History",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sacde/volumen/obra/model/formatter",
    "sacde/volumen/obra/model/detalle",
    "sacde/volumen/obra/service/Service"
], (Controller, History, JSONModel, MessageBox, formatter, detalle, Service) => {
    "use strict";

    // Tipo de la URL → pestaña.
    const TAB_POR_TIPO = { PROVISION: "provisiones", REIMPUTACION: "reimputaciones", NOMINA: "nomina" };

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
                tab: TAB_POR_TIPO[oQuery.tipo] || "reimputaciones",
                conObra: false,
                totales: {},
                provisiones: detalle.vacio(),
                reimputaciones: detalle.vacio(),
                nomina: detalle.vacio()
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
                    ...detalle.TABS.map(sTab => Service.getDetalle(detalle.ENTIDADES[sTab], oFiltros))
                ]);
                oVista.setProperty("/totales", this._totales(aVolumen));
                detalle.TABS.forEach((sTab, i) => {
                    const { filas, total } = aDetalles[i];
                    oVista.setProperty("/" + sTab, {
                        ...detalle.vacio(),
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
            detalle.filtrar(this.getView().getModel("vista"), this.getView().getModel("fil").getData());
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

        // Exporta el listado (filtrado) de la pestaña activa.
        onExportar() {
            const sTab = this.getView().getModel("vista").getProperty("/tab");
            const sObra = formatter.obra(this._filtros.centro).replace(/\s+/g, "_");
            detalle.exportar(sTab, this.getView().getModel("vista").getProperty(`/${sTab}/visibles`), k => this._texto(k),
                `${detalle.ENTIDADES[sTab]}_obra_${sObra}_${this._filtros.desde}_${this._filtros.hasta}.xlsx`);
        },

        _texto(sClave, aArgs) {
            return this.getOwnerComponent().getModel("i18n").getResourceBundle().getText(sClave, aArgs);
        }
    });
});
