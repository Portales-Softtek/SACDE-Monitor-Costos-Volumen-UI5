sap.ui.define([
    "sap/ui/core/UIComponent",
    "sap/ui/model/json/JSONModel",
    "sacde/volumen/obra/model/models",
    "sacde/volumen/obra/service/Service"
], (UIComponent, JSONModel, models, Service) => {
    "use strict";

    // Período por defecto: los últimos tres meses completos más el actual.
    function _periodoPorDefecto() {
        const hoy = new Date();
        const desde = new Date(hoy.getFullYear(), hoy.getMonth() - 3, 1);
        return { desde: _iso(desde), hasta: _iso(hoy) };
    }

    function _iso(d) {
        const p = n => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    }

    return UIComponent.extend("sacde.volumen.obra.Component", {
        metadata: {
            manifest: "json",
            interfaces: ["sap.ui.core.IAsyncContentCreation"]
        },

        init() {
            Service.init(this.getManifestObject().resolveUri("reporting/"));

            UIComponent.prototype.init.apply(this, arguments);

            this.setModel(models.createDeviceModel(), "device");
            // Filtros compartidos entre la lista de obras y el detalle, para que al
            // volver de una obra se mantenga lo que el usuario había buscado.
            // tipoCentro: OBRA (por defecto, sin sede) | SEDE | TODOS.
            this.setModel(new JSONModel({ ..._periodoPorDefecto(), centro: "", tipo: "", tipoCentro: "OBRA" }), "filtros");

            this.getRouter().initialize();
        },

        // Los filtros viajan en la URL (?desde=…&hasta=…&tipo=…): un link a una
        // obra abre con el mismo período.
        filtrosDesdeQuery(oQuery) {
            const oFiltros = this.getModel("filtros");
            if (!oQuery) {
                return oFiltros.getData();
            }
            ["desde", "hasta"].forEach(k => {
                if (oQuery[k] !== undefined) {
                    oFiltros.setProperty("/" + k, oQuery[k]);
                }
            });
            // tipo y centro son opcionales: si no vienen en la URL es «todos».
            oFiltros.setProperty("/tipo", oQuery.tipo || "");
            oFiltros.setProperty("/centro", oQuery.centro || "");
            // Sin tipoCentro en la URL (links viejos) se muestran solo las obras.
            oFiltros.setProperty("/tipoCentro", oQuery.tipoCentro || "OBRA");
            return oFiltros.getData();
        },

        queryDeFiltros() {
            const o = this.getModel("filtros").getData();
            const oQuery = { desde: o.desde, hasta: o.hasta, tipoCentro: o.tipoCentro || "OBRA" };
            if (o.tipo) { oQuery.tipo = o.tipo; }
            if (o.centro) { oQuery.centro = o.centro; }
            return oQuery;
        }
    });
});
