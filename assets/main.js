/* rpgp.app
 *
 * Two jobs: remember a light/dark choice, and drive the certificate list in
 * the hero, which is the app's own window rebuilt in HTML. The page is dark
 * by default; `.light` is the opt-out and it is kept in localStorage.
 *
 * Nothing here is required to read the page. The certificate list and the
 * details pane are in index.html already, with Ada selected; this file only
 * takes over so that clicking and arrowing between rows works.
 */
(function () {
    "use strict";

    /* ------------------------------------------------------------ theme */

    var root = document.documentElement;
    var themeColor = document.querySelector('meta[name="theme-color"]');
    var stored = null;

    try {
        stored = localStorage.getItem("rpgp-theme");
    } catch (e) {
        /* Private mode, or storage disabled. The dark default stands. */
    }

    /* Reflect the theme on the control, including before anybody has chosen
       one — there is no media query behind this, so the button describes the
       stylesheet's own default until it is told otherwise. */
    function syncButton(theme) {
        var button = document.getElementById("theme-toggle");
        if (!button) { return; }
        button.setAttribute("aria-pressed", String(theme === "dark"));
        button.setAttribute("aria-label", "Dark theme");
    }

    function apply(theme) {
        /* Transitions off across the switch, and a forced reflow in the middle
           of it. A declared transition stops the property being recomputed
           when only a custom property underneath it changed, so the header,
           the nav links, the copy buttons and the selected row kept the
           palette they were built with. Reading a layout property with
           transitions suppressed forces the recalculation that settles them,
           and restoring transitions afterwards has nothing left to animate.

           Only `.light` is toggled: dark is what the stylesheet already does,
           so a `dark` class would be a class with no rule behind it. */
        root.classList.add("theming");
        root.classList.toggle("light", theme === "light");
        void root.offsetHeight;
        root.classList.remove("theming");

        /* Keep the browser chrome on the same palette as the page. */
        if (themeColor) {
            themeColor.setAttribute("content", theme === "light" ? "#f2f2ef" : "#0c0e11");
        }

        syncButton(theme);
    }

    /* Dark unless the visitor has opted into light. */
    function current() {
        return root.classList.contains("light") ? "light" : "dark";
    }

    /* The head script already stamped `.light` and `theme-color` if stored;
       here we only sync the toggle button without forcing a load-time reflow. */
    if (stored !== "light" && stored !== "dark") { stored = null; }
    syncButton(current());

    var toggle = document.getElementById("theme-toggle");
    if (toggle) {
        toggle.hidden = false;
        toggle.addEventListener("click", function () {
            var next = current() === "dark" ? "light" : "dark";
            try {
                localStorage.setItem("rpgp-theme", next);
            } catch (e) {
                /* Not being able to remember the choice is not worth an error. */
            }
            apply(next);
        });
    }

    /* ------------------------------------------------------ page chrome */

    /* The header has no bottom rule until the page has moved, the way the
       app's toolbar only separates once there is something above it. */
    var head = document.getElementById("siteHead");
    if (head) {
        var ticking = false;
        var onScroll = function () {
            if (ticking) { return; }
            ticking = true;
            requestAnimationFrame(function () {
                head.classList.toggle("is-stuck", window.scrollY > 8);
                ticking = false;
            });
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        onScroll();
    }

    /* Install method tabs: hidden in HTML so JS-off readers see every pane. */
    document.querySelectorAll(".install-switcher").forEach(function (switcher) {
        var tablist = switcher.querySelector(".install-tabs");
        if (!tablist) { return; }
        var tabs = Array.prototype.slice.call(tablist.querySelectorAll('[role="tab"]'));
        var panes = tabs.map(function (tab) {
            return document.getElementById(tab.getAttribute("aria-controls"));
        });
        if (!tabs.length) { return; }

        function activate(index, focus) {
            tabs.forEach(function (tab, i) {
                var on = i === index;
                tab.setAttribute("aria-selected", String(on));
                tab.tabIndex = on ? 0 : -1;
                if (panes[i]) { panes[i].hidden = !on; }
            });
            if (focus) { tabs[index].focus(); }
        }

        tablist.hidden = false;
        activate(0, false);

        tabs.forEach(function (tab, index) {
            tab.addEventListener("click", function () { activate(index, false); });
            tab.addEventListener("keydown", function (event) {
                var next = null;
                if (event.key === "ArrowRight") { next = (index + 1) % tabs.length; }
                else if (event.key === "ArrowLeft") { next = (index - 1 + tabs.length) % tabs.length; }
                else if (event.key === "Home") { next = 0; }
                else if (event.key === "End") { next = tabs.length - 1; }
                if (next !== null) {
                    event.preventDefault();
                    activate(next, true);
                }
            });
        });
    });

    /* Copy affordance, lifted from the app's FieldRow: the glyph swaps to a
       tick tinted --ok and holds for 1600ms. */
    var copyStatus = document.getElementById("copy-status");
    function announce(message) {
        if (copyStatus) { copyStatus.textContent = message; }
    }

    document.querySelectorAll(".cmd").forEach(function (cmd) {
        var button = cmd.querySelector(".copy");
        if (!button) { return; }
        if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
            button.remove();
            return;
        }
        button.hidden = false;
        var use = button.querySelector("use");
        var timer = null;
        button.addEventListener("click", function () {
            navigator.clipboard.writeText(cmd.dataset.copy).then(function () {
                cmd.classList.add("is-copied");
                use.setAttribute("href", "#i-check");
                announce("Copied " + cmd.dataset.copy + " to the clipboard.");
                clearTimeout(timer);
                timer = setTimeout(function () {
                    cmd.classList.remove("is-copied");
                    use.setAttribute("href", "#i-file");
                    announce("");
                }, 1600);
            }, function () {
                /* Clipboard refused. Say so rather than failing silently: the
                   command is on screen and can still be selected by hand. */
                announce("Could not copy. Select the command and copy it manually.");
            });
        });
    });

    /* ------------------------------------------------- the window's data
     *
     * The throwaway certificates from
     * crates/rpgp-core/examples/seed-demo-store.rs, whose comment documents
     * exactly the trust graph reproduced here:
     *
     *     Ada, Grace   own keys, so trust roots      -> verified
     *     Alan         certified in full by Ada      -> verified
     *     Barbara      trusted introducer, from Ada  -> verified
     *     Katherine    certified by Barbara          -> verified, one hop out
     *     Radia        partially certified by Ada    -> partly verified
     *     Linus        nobody has vouched for them   -> unverified
     */

    var CERTS = [
        {
            name: "Ada Lovelace", email: "ada@analytical.engine",
            fp: "4E342E8EFC1F755FF26F929642851AE32ED6D571D110941430396EE231C6789D",
            type: "Ed25519", secret: true, tint: 0,
            auth: "verified",
            certs: []
        },
        {
            name: "Grace Hopper", email: "grace@navy.mil",
            fp: "13B4B9DB2E7036BF708E51D5767EA43057B7144F00C61FA41541E82788BDF143",
            type: "RSA", secret: true, tint: 1,
            auth: "verified",
            certs: []
        },
        {
            name: "Alan Turing", email: "alan@bletchley.uk",
            fp: "118306222A5C670A19933CE2F7B7DD5D38F75D08C02711A21E86C98F64D4F4D9",
            type: "Ed25519", secret: false, tint: 2,
            auth: "verified",
            certs: [{ who: "Ada Lovelace <ada@analytical.engine> (you)", detail: "full · publishable · 2026-08-11" }]
        },
        {
            name: "Barbara Liskov", email: "barbara@substitution.org",
            fp: "E7F9BD949327F82BBA66CF51709BC252CB9454BCDAE8513AC8B3B895E3B99F89",
            type: "Ed25519", secret: false, tint: 3,
            auth: "verified",
            certs: [{ who: "Ada Lovelace <ada@analytical.engine> (you)", detail: "full · introducer · publishable · 2026-08-11" }]
        },
        {
            name: "Katherine Johnson", email: "katherine@nasa.gov",
            fp: "C1BFF3BED5E3ADA485575632D894498694987FB3FC36C6DD8374FC4B87F1CE63",
            type: "Ed25519", secret: false, tint: 4,
            auth: "verified",
            certs: [{ who: "Barbara Liskov <barbara@substitution.org>", detail: "full · publishable · 2026-08-11" }]
        },
        {
            name: "Radia Perlman", email: "radia@spanning.tree",
            fp: "C380A4E2DC37BB5DF0EF1A1EF5248B76FDF121A29433EEECEAA56C03EF9A7884",
            type: "RSA", secret: false, tint: 5,
            auth: "partly verified",
            certs: [{ who: "Ada Lovelace <ada@analytical.engine> (you)", detail: "partial · local · 2026-08-11" }]
        },
        {
            name: "Linus Torvalds", email: "linus@kernel.org",
            fp: "46F7D4AB3E05E2C702CC36EAFB6E80F98F8B38B02666687B9094D883138391A1",
            type: "Ed25519", secret: false, tint: 2,
            auth: "unverified",
            certs: []
        }
    ];

    /* One run of the seeder made all seven, and KeyGenRequest::new pre-fills
       two years. The app prints both dates as %Y-%m-%d. */
    var CREATED = "2026-08-11";
    var EXPIRES = "2028-08-10";

    /* The app groups the fingerprint in fours, so a person can read it aloud
       or check it against a card. */
    function pretty(fp) {
        return fp.replace(/(.{4})/g, "$1 ").trim();
    }

    function initials(name) {
        return name.split(" ").slice(0, 2).map(function (p) { return p[0]; }).join("");
    }

    function esc(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c];
        });
    }

    function fieldRow(label, value) {
        return '<div class="field-row"><dt>' + esc(label) + "</dt>" +
            '<dd class="mono">' + esc(value) + "</dd></div>";
    }

    function icon(id) {
        return '<svg class="ico" aria-hidden="true"><use href="#' + esc(id) + '"/></svg>';
    }

    /* The app's TRUST section is one sentence chosen by authentication
       state, not per-certificate prose. */
    function trustLine(auth) {
        if (auth === "verified") {
            return "The web of trust confirms this identity.";
        }
        if (auth === "partly verified") {
            return "Some evidence for this identity, but not enough to rely on.";
        }
        return "Nothing vouches for this identity yet.";
    }

    function authPill(cert) {
        if (cert.auth === "verified") {
            return '<span class="pill pill-ok">' + icon("i-certify") + "verified</span>";
        }
        if (cert.auth === "partly verified") {
            return '<span class="pill pill-warn">' + icon("i-certify") + "partly verified</span>";
        }
        return "";
    }

    function secretPill(cert) {
        return cert.secret
            ? '<span class="pill pill-accent">' + icon("i-key") + "secret key</span>"
            : "";
    }

    function metaCell(label, value) {
        return '<div class="meta-cell"><span class="meta-k">' + esc(label) +
            '</span><span class="meta-v">' + esc(value) + "</span></div>";
    }

    var list = document.getElementById("certList");
    var details = document.getElementById("details");
    if (!list || !details) { return; }

    var canCopy = !!(navigator.clipboard && typeof navigator.clipboard.writeText === "function");
    var fpCopyTimer = null;
    var selected = 0;

    function renderDetails() {
        var cert = CERTS[selected];
        var root = cert.secret;
        var pills = ['<span class="pill pill-ok">valid</span>'];
        if (cert.auth !== "unverified") { pills.push(authPill(cert)); }
        if (cert.secret) { pills.push(secretPill(cert)); }

        var copyControl = canCopy
            ? '<button class="fp-copy-label fp-copy-btn" type="button" data-fp="' + esc(cert.fp) + '" aria-label="Copy fingerprint">' +
                icon("i-file") + '<span class="fp-copy-text">Copy</span></button>'
            : '<span class="fp-copy-label">' + icon("i-file") + "Copy</span>";

        var certListHtml = cert.certs.map(function (c) {
            return '<div class="cert-entry">' +
                icon("i-certify") +
                '<div class="cert-entry-body">' +
                    '<span class="cert-entry-who">' + esc(c.who) + "</span>" +
                    '<span class="cert-entry-meta">' + esc(c.detail) + "</span>" +
                "</div>" +
            "</div>";
        }).join("");

        details.innerHTML = '' +
            '<div class="details-head">' +
                '<span class="monogram monogram-lg" aria-hidden="true" style="--tint: var(--mono-' + cert.tint + ')">' +
                    esc(initials(cert.name)) +
                "</span>" +
                '<span class="details-id">' +
                    '<span class="details-name">' + esc(cert.name) + "</span>" +
                    '<span class="details-mail">' + esc(cert.email) + "</span>" +
                "</span>" +
            "</div>" +
            '<div class="pills">' + pills.join(" ") + "</div>" +
            '<div class="details-quick">' +
                '<span class="btn btn-primary">' + icon("i-lock") + "Encrypt to…</span>" +
                '<span class="btn">' + icon("i-arrow-out") + "Export…</span>" +
            "</div>" +
            '<div class="fp-card">' +
                '<div class="fp-head">' +
                    '<span class="section-label">FINGERPRINT</span>' +
                    copyControl +
                "</div>" +
                '<p class="fp-value">' + esc(pretty(cert.fp)) + "</p>" +
            "</div>" +
            '<div class="meta-card">' +
                '<div class="meta-grid">' +
                    metaCell("Algorithm", cert.type) +
                    metaCell("Usage", "CSE") +
                    metaCell("Created", CREATED) +
                    metaCell("Expires", EXPIRES) +
                "</div>" +
                '<dl class="meta-rows">' +
                    fieldRow("Key ID", cert.fp.slice(0, 16)) +
                    fieldRow("User IDs", cert.name + " <" + cert.email + ">") +
                "</dl>" +
            "</div>" +
            '<div class="divider"></div>' +
            '<p class="section-label">TRUST</p>' +
            '<p class="trust-line">' + esc(trustLine(cert.auth)) + "</p>" +
            '<div class="trust-check-group">' +
                '<span class="check' + (root ? " is-checked is-disabled" : "") + '">' +
                    '<span class="box">' + icon("i-check") + "</span>Trust root" +
                    '<span class="visually-hidden"> (' + (root ? "checked" : "unchecked") + ")</span>" +
                "</span>" +
                '<p class="trust-note">' +
                    (root
                        ? "Keys you generate here are always trust roots."
                        : "Certifications made by this key count as evidence.") +
                "</p>" +
            "</div>" +
            certListHtml;

        var copyBtn = details.querySelector(".fp-copy-btn");
        if (copyBtn) {
            copyBtn.addEventListener("click", function () {
                navigator.clipboard.writeText(copyBtn.dataset.fp).then(function () {
                    var use = copyBtn.querySelector("use");
                    var text = copyBtn.querySelector(".fp-copy-text");
                    copyBtn.classList.add("is-copied");
                    if (use) { use.setAttribute("href", "#i-check"); }
                    if (text) { text.textContent = "Copied"; }
                    announce("Copied fingerprint to the clipboard.");
                    clearTimeout(fpCopyTimer);
                    fpCopyTimer = setTimeout(function () {
                        copyBtn.classList.remove("is-copied");
                        if (use) { use.setAttribute("href", "#i-file"); }
                        if (text) { text.textContent = "Copy"; }
                        announce("");
                    }, 1600);
                }, function () {
                    announce("Could not copy. Select the fingerprint and copy it manually.");
                });
            });
        }
    }

    renderDetails();

    function select(index, focus) {
        if (index === selected && focus) {
            var currentRow = list.children[selected];
            if (currentRow) { currentRow.focus(); }
            return;
        }
        var prevRow = list.children[selected];
        if (prevRow) {
            prevRow.setAttribute("aria-selected", "false");
            prevRow.tabIndex = -1;
        }
        selected = index;
        var nextRow = list.children[selected];
        if (nextRow) {
            nextRow.setAttribute("aria-selected", "true");
            nextRow.tabIndex = 0;
            if (focus) { nextRow.focus(); }
        }
        renderDetails();
    }

    list.addEventListener("click", function (event) {
        var row = event.target.closest(".cert-row");
        if (row) { select(Number(row.dataset.index), true); }
    });

    /* Arrow keys move through the list, the way they do in the app. */
    list.addEventListener("keydown", function (event) {
        var next = null;
        if (event.key === "ArrowDown") { next = (selected + 1) % CERTS.length; }
        if (event.key === "ArrowUp") { next = (selected - 1 + CERTS.length) % CERTS.length; }
        if (event.key === "Home") { next = 0; }
        if (event.key === "End") { next = CERTS.length - 1; }
        if (next !== null) {
            event.preventDefault();
            select(next, true);
        }
    });
}());
