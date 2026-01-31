/** @odoo-module **/
import { registry } from "@web/core/registry";
import { _t } from "@web/core/l10n/translation";
import { onMounted, Component, useEffect } from "@odoo/owl";
import { onWillStart, useState } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";
import { user } from "@web/core/user";

export class oHomePage extends Component {
    static template = "oBoard";
    static props = ["*"];

    deferredPrompt = null;

    setup() {
        this.effect = useService("effect");
        this.action = useService("action");
        this.orm = useService("orm");

        this.state = useState({
            dashboards_templates: ["oWorkspace"], // no sidebar
            oi_bse: {},
            oi_set: { user_slicer: "cy", date_from: null, date_to: null },
            dateFilterOptions: [
                { value: "all", label: "Todo el tiempo" },
                { value: "today", label: "Hoy" },
                { value: "this_week", label: "Esta Semana" },
                { value: "this_month", label: "Este Mes" },
                { value: "this_quarter", label: "Este Trimestre" },
                { value: "cy", label: "Este Año" },         
                { value: "last_day", label: "Día Anterior" },
                { value: "last_week", label: "Semana Anterior" },
                { value: "last_month", label: "Ultimo Mes" },
                { value: "last_quarter", label: "Ultimo Trimestre" },
                { value: "last_year", label: "Ultimo año" },
                { value: "last_7", label: "Últimos 7 días" },
                { value: "last_30", label: "Últimos 30 días" },
                { value: "last_90", label: "Últimos 90 días" },
                { value: "last_365", label: "Últimos 365 días" },
                { value: "custom", label: "Rango personalizado" },
            ],
            oi_usd: {},
            templates: [],
            isAdmin: false,
            isDataReady: false,
        });

        // Lifecycle: init
        onWillStart(async () => {
            this.state.isAdmin = await user.hasGroup("base.group_erp_manager");

            const params = this.getParamsFromUrl();
            this.state.oi_set.user_slicer = params.dtf;
            this.state.oi_set.date_from = params.date_from;
            this.state.oi_set.date_to = params.date_to;

            await this.fetchData(this.state.oi_set.user_slicer);

            this.state.isDataReady = true;
        });

        onMounted(async () => {
            this.title = "Dashboard";

            // Ya existe el DOM => ahora sí renderiza
            await this.refreshDashboard();

            window.addEventListener("beforeinstallprompt", (event) => {
                event.preventDefault();
                this.deferredPrompt = event;

                const installButton = document.getElementById("install-button");
                if (installButton) {
                    installButton.style.display = "block";
                    installButton.addEventListener("click", () => this.showInstallPrompt());
                }
            });
        });

        // Watch URL changes (back/forward)
        useEffect(() => {
            const handlePopState = () => {
                const { dtf, date_from, date_to } = this.getParamsFromUrl();

                this.state.oi_set.user_slicer = dtf;
                this.state.oi_set.date_from = date_from;
                this.state.oi_set.date_to = date_to;

                this.refreshDashboard().catch(console.error);
            };

            window.addEventListener("popstate", handlePopState);
            return () => window.removeEventListener("popstate", handlePopState);
        }, () => []);

    }

    // ---------------------------
    // URL helpers
    // ---------------------------
    getParamsFromUrl() {
        const urlParams = new URLSearchParams(window.location.search);
        return {
            dtf: urlParams.get("dtf") || "cy",
            date_from: urlParams.get("date_from") || null,
            date_to: urlParams.get("date_to") || null,
        };
    }

    buildPayload() {
        return {
            dtf: this.state.oi_set.user_slicer || "cy",
            date_from: this.state.oi_set.date_from || null,
            date_to: this.state.oi_set.date_to || null,
        };
    }

    updateUrlFromState() {
        const url = new URL(window.location);

        url.searchParams.set("dtf", this.state.oi_set.user_slicer || "cy");

        if (this.state.oi_set.date_from) url.searchParams.set("date_from", this.state.oi_set.date_from);
        else url.searchParams.delete("date_from");

        if (this.state.oi_set.date_to) url.searchParams.set("date_to", this.state.oi_set.date_to);
        else url.searchParams.delete("date_to");

        window.history.pushState({}, "", url);
    }

    // ---------------------------
    // Date range handlers (estos se llaman desde XML)

    onDtfChange(ev) {
        const val = ev.target.value || "cy";
        this.state.oi_set.user_slicer = val;

        // Si no es custom, limpia el rango para que NO afecte resultados
        if (val !== "custom") {
            this.state.oi_set.date_from = null;
            this.state.oi_set.date_to = null;
        }

        this.updateUrlFromState();
        this.refreshDashboard().catch(console.error);
    }
    // ---------------------------
    onDateFromChange(ev) {
        this.state.oi_set.date_from = ev.target.value || null;
        this.updateUrlFromState();
        this.refreshDashboard().catch(console.error);
    }

    onDateToChange(ev) {
        this.state.oi_set.date_to = ev.target.value || null;
        this.updateUrlFromState();
        this.refreshDashboard().catch(console.error);
    }

    clearDateRange() {
        this.state.oi_set.date_from = null;
        this.state.oi_set.date_to = null;
        this.updateUrlFromState();
        this.refreshDashboard().catch(console.error);
    }

    // ---------------------------
    // Main refresh
    // ---------------------------
    async refreshDashboard() {
        const { dtf, date_from, date_to } = this.buildPayload();

        await this.fetchData(dtf);

        await Promise.all([
            this.render_cards(dtf, date_from, date_to),
            this.render_graphs(dtf, date_from, date_to),
            this.render_lists(dtf, date_from, date_to),
        ]);
    }

    async fetchData(dtf) {
        try {
            const bse_data = await this.orm.call("odi.home.page", "get_base_data", [dtf]);
            this.state.oi_bse = bse_data && typeof bse_data === "object" ? bse_data : {};

            const sett_data = await this.orm.call("odi.home.page", "get_sett_data", [dtf]);
            if (sett_data) {
                this.state.oi_set = { ...this.state.oi_set, ...sett_data };
            }
        } catch (error) {
            console.error("Error fetching data:", error);
        }
    }

    // ---------------------------
    // Quick filter buttons
    // ---------------------------
    applyDateFilter(filter) {
        this.state.oi_set.user_slicer = filter;
        this.updateUrlFromState();
        this.refreshDashboard().catch(console.error);
    }

    showInstallPrompt() {
        if (!this.deferredPrompt) return;
        this.deferredPrompt.prompt();
        this.deferredPrompt.userChoice.finally(() => {
            this.deferredPrompt = null;
        });
    }

    parseNumber(raw) {
    if (raw == null) return null;
    const s = String(raw).trim().replace(/,/g, "");
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : null;
    }

    getKpiInfo(val, kpiRaw) {
        const kpiStr = (kpiRaw ?? "").toString().trim();
        const current = Number.isFinite(Number(val)) ? Number(val) : 0;

        // 1) Formato "208 / 720"
        if (kpiStr.includes("/")) {
            const [a, b] = kpiStr.split("/").map((x) => this.parseNumber(x));
            const cur = Number.isFinite(a) ? a : current;
            const tgt = Number.isFinite(b) ? b : null;

            if (tgt && tgt > 0) {
                const pct = Math.max(0, Math.min(100, (cur / tgt) * 100));
                return { isKpi: true, current: cur, target: tgt, percent: pct };
            }
            return { isKpi: false };
        }

        // 2) Solo número => meta (ej "720")
        const targetOnly = this.parseNumber(kpiStr);
        if (targetOnly && targetOnly > 0) {
            const pct = Math.max(0, Math.min(100, (current / targetOnly) * 100));
            return { isKpi: true, current, target: targetOnly, percent: pct };
        }

        // 3) No es KPI
        return { isKpi: false };
    }

    // ---------------------------
    // Cards
    // ---------------------------
    async render_cards(dtf, date_from, date_to) {
        try {
            const usr_data = await this.orm.call("odi.home.page", "get_card_data", [
                dtf,
                date_from,
                date_to,
            ]);

            const cardContainer = document.getElementById("cardsContainer");
            if (!cardContainer) return;

            cardContainer.innerHTML = "";

            if (!usr_data || typeof usr_data !== "object") return;

            this.state.oi_usd = {};
            const uniqueTiles = new Set();

            // Detecta tiles por *_head
            Object.keys(usr_data).forEach((key) => {
                if (!key.endsWith("_head")) return;

                const tile = key.replace(/_head$/, "");
                if (!tile) return;

                // Solo tiles con head configurado
                if (usr_data[key] == null) return;

                if (uniqueTiles.has(tile)) return;
                uniqueTiles.add(tile);

                this.state.oi_usd[`${tile}_lab`] = usr_data[key];
                this.state.oi_usd[`${tile}_val`] = usr_data[`${tile}_count`] ?? 0;
                this.state.oi_usd[`${tile}_kpi`] = usr_data[`${tile}_kpi`] ?? "";
                this.state.oi_usd[`${tile}_model`] = usr_data[`${tile}_model`] ?? "";
                this.state.oi_usd[`${tile}_view_mode`] = usr_data[`${tile}_view_mode`] ?? "";
                this.state.oi_usd[`${tile}_views`] = usr_data[`${tile}_views`] ?? [];
                this.state.oi_usd[`${tile}_domain`] = usr_data[`${tile}_domain`] ?? [];
                this.state.oi_usd[`${tile}_target`] = usr_data[`${tile}_target`] ?? "current";
            });

            uniqueTiles.forEach((tile) => {
                const label = this.state.oi_usd[`${tile}_lab`] ?? "";
                const val = this.state.oi_usd[`${tile}_val`] ?? 0;
                const kpiRaw = this.state.oi_usd[`${tile}_kpi`] ?? "";

                const kpi = this.getKpiInfo(val, kpiRaw);

                const cardDiv = document.createElement("div");
                cardDiv.className = `home-card ${this.getCardClass()}`.trim();

                if (kpi.isKpi) {
                    // KPI card (como tu imagen)
                    cardDiv.innerHTML = `
                        <div class="kpi-tile kpi-mode">
                            <div class="kpi-label">${label}</div>

                            <div class="kpi-main">
                                <span class="kpi-current">${kpi.current}</span>
                                <span class="kpi-sep"> / </span>
                                <span class="kpi-target">${kpi.target}</span>
                            </div>

                            <div class="kpi-bar" role="progressbar"
                                aria-valuemin="0" aria-valuemax="100"
                                aria-valuenow="${Math.round(kpi.percent)}">
                                <div class="kpi-bar-fill" style="width:${kpi.percent}%;"></div>
                            </div>

                            <div class="kpi-percent">${Math.round(kpi.percent)}%</div>
                        </div>
                    `;
                } else {
                    // Normal card
                    cardDiv.innerHTML = `
                        <div class="kpi-tile">
                            <div class="kpi-label">${label}</div>
                            <div class="kpi-value">${val}</div>
                        </div>
                    `;
                }

                cardDiv.addEventListener("click", () => this.handleCardClick(tile));
                cardContainer.appendChild(cardDiv);
            });
        } catch (error) {
            console.error("Error rendering cards:", error);
        }
    }

    // ---------------------------
    // Graphs
    // ---------------------------
    async render_graphs(dtf, date_from, date_to) {
        try {
            const sett_data = await this.orm.call("odi.home.page", "get_sett_data", [dtf]);
            const layout = parseInt(sett_data?.graph_layout || 3, 10);
            const columnsClass = `col-lg-${12 / layout}`;

            const data = await this.orm.call("odi.home.page", "get_graphs", [
                dtf,
                date_from,
                date_to,
            ]);
            console.log("[home_page] get_graphs raw:", data);

            const graphContainer = document.getElementById("graphsContainer");
            if (!graphContainer) return;

            graphContainer.innerHTML = "";

            if (!Array.isArray(data)) return;

            data.forEach((graph, index) => {
                const safeHeader = (graph.header || `Graph ${index + 1}`).toString();
                const slug = safeHeader.toLowerCase().replace(/[^a-z0-9_]+/g, "_");
                const graphId = `graph_${index + 1}_${slug}`;

                const values = Array.isArray(graph.values) ? graph.values : [];
                const labels = Array.isArray(graph.labels) ? graph.labels : [];
                const header = safeHeader;
                const graph_type = graph.graph_type || "bar";
                const graph_colors = Array.isArray(graph.graph_colors) ? graph.graph_colors : [];
                const graph_legend = graph.graph_legend || "auto";

                const graphDiv = document.createElement("div");
                graphDiv.classList.add("x-card", "text-color", columnsClass);
                graphDiv.innerHTML = `
                    <div class="x-card-body pb-0">
                        <p class="stat-head" style="padding: 0px;">${header}</p>
                    </div>
                    <canvas id="${graphId}" style="width:100%;"></canvas>
                `;
                graphContainer.appendChild(graphDiv);

                const canvas = document.getElementById(graphId);
                if (!canvas) return;

                const ctx = canvas.getContext("2d");
                if (typeof Chart === "undefined") {
                    console.error("[home_page] Chart.js no esta cargado; no se puede renderizar graficas");
                    return;
                }
                new Chart(ctx, {
                    type: graph_type,
                    data: {
                        labels,
                        datasets: [
                            {
                                data: values,
                                backgroundColor:
                                    graph_colors.length > 0
                                        ? graph_colors
                                        : ["#70cac1", "#659d4e", "#208cc2"],
                            },
                        ],
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: {
                            legend: {
                                display:
                                    graph_legend === "on"
                                        ? true
                                        : graph_legend === "off"
                                        ? false
                                        : true,
                            },
                        },
                    },
                });

                // altura consistente para que se acomode en grid bonito
                canvas.parentElement.style.height = "260px";
            });
        } catch (error) {
            console.error("Error rendering graphs:", error);
        }
    }

    // ---------------------------
    // Lists
    // ---------------------------
    async render_lists(dtf, date_from, date_to) {
        try {
            const sett_data = await this.orm.call("odi.home.page", "get_sett_data", [dtf]);
            const layout = parseInt(sett_data?.list_layout || 3, 10);
            const columnsClass = `col-lg-${12 / layout}`;

            const data = await this.orm.call("odi.home.page", "get_lists", [
                dtf,
                date_from,
                date_to,
            ]);

            const listsContainer = document.getElementById("listsContainer");
            if (!listsContainer) return;

            listsContainer.innerHTML = "";

            if (!Array.isArray(data)) return;

            data.forEach((list, index) => {
                const safeHeader = (list.header || `List ${index + 1}`).toString();
                const listId = `list_${index + 1}_${safeHeader.replace(/\s+/g, "_")}`;

                const items = Array.isArray(list.items) ? list.items : [];
                const columns = Array.isArray(list.columns) ? list.columns : [];

                const listDiv = document.createElement("div");
                listDiv.classList.add("list-card", "text-color", columnsClass);

                listDiv.innerHTML = `
                    <div class="x-card-body pb-0">
                        <p class="stat-head" style="padding: 0px;">${safeHeader}</p>
                        <ul id="${listId}" class="kpi-list">
                            <li class="header-row">
                                ${columns.map((col) => `<span>${col}</span>`).join("")}
                            </li>
                            ${items
                                .map(
                                    (item) => `
                                <li>
                                    ${columns
                                        .map((col) => `<span>${item?.[col] ?? ""}</span>`)
                                        .join("")}
                                </li>
                            `
                                )
                                .join("")}
                        </ul>
                    </div>
                `;

                listsContainer.appendChild(listDiv);
            });
        } catch (error) {
            console.error("Error rendering lists:", error);
        }
    }

    // ---------------------------
    // UI helpers
    // ---------------------------
    getCardClass() {
        const sizeMap = {
            "1": "home-card-small",
            "2": "home-card-medium",
            "3": "home-card-large",
            "4": "home-card-xl",
        };
        const size = (this.state.oi_set.card || "2").toString();
        return sizeMap[size] || "home-card-medium";
    }

    btn_setting() {
        this.action.doAction({
            name: _t("Setting"),
            type: "ir.actions.act_window",
            res_model: "odi.hp.setting",
            view_mode: "list",
            views: [[false, "list"], [false, "form"]],
            target: "current",
        });
    }

    btn_kpi() {
        this.action.doAction({
            name: _t("Config"),
            type: "ir.actions.act_window",
            res_model: "odi.hp.config",
            view_mode: "list",
            views: [[false, "list"], [false, "form"]],
            domain: [["company_id", "=", this.state.oi_bse.company_id?.id]],
            target: "current",
        });
    }

    handleCardClick(tile) {
        const tileData = this.state.oi_usd;
        if (!tileData?.[`${tile}_model`]) return;

        this.action.doAction({
            name: tileData[`${tile}_lab`] || "KPI Data",
            type: "ir.actions.act_window",
            res_model: tileData[`${tile}_model`],
            view_mode: tileData[`${tile}_view_mode`],
            views: tileData[`${tile}_views`],
            domain: tileData[`${tile}_domain`],
            target: tileData[`${tile}_target`],
        });
    }
}

// Register
registry.category("actions").add("home_page", oHomePage);