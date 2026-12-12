// Where the GTK drop/drag helper window (tools/shelf-dnd.js) has to sit over the Shelf, and
// where its drag-out hit boxes go: one per pinned file row, plus "Drag All". Positions are
// stage coordinates; rows are relative to the layout's origin.

const HIDDEN = Object.freeze({visible: false, x: 0, y: 0, width: 0, height: 0, rows: []});

function boundsOf(actor) {
    const [x, y] = actor.get_transformed_position();
    const [w, h] = actor.get_transformed_size();
    return {x, y, w, h};
}

// shelf: {actor, scroll, uriItems: [ShelfItem], dragAllBtn, uris}
export function computeOverlayLayout(shelf) {
    if (!shelf.actor.mapped)
        return HIDDEN;

    if (shelf.uriItems.length === 0) {
        const a = boundsOf(shelf.actor);
        return {
            visible: a.w >= 4 && a.h >= 4,
            x: Math.round(a.x),
            y: Math.round(a.y),
            width: Math.max(1, Math.round(a.w)),
            height: Math.max(1, Math.round(a.h)),
            rows: [],
        };
    }

    const s = boundsOf(shelf.scroll);
    const rawRows = [];
    for (const item of shelf.uriItems) {
        const r = boundsOf(item.main);
        // Only the part of the row the scroll view actually shows can be grabbed.
        const top = Math.max(s.y, r.y);
        const bottom = Math.min(s.y + s.h, r.y + r.h);
        if (bottom - top >= 4 && r.w >= 4) {
            rawRows.push({uris: [item.uri], name: item.name, x: Math.round(r.x), y: Math.round(top),
                width: Math.round(r.w), height: Math.round(bottom - top)});
        }
    }
    const drag = shelf.dragAllBtn;
    if (drag.visible && drag.mapped) {
        const d = boundsOf(drag);
        if (d.w >= 4 && d.h >= 4) {
            rawRows.push({uris: shelf.uris, name: `${shelf.uris.length} items`, x: Math.round(d.x),
                y: Math.round(d.y), width: Math.round(d.w), height: Math.round(d.h)});
        }
    }

    const x = Math.round(s.x);
    const y = Math.round(s.y);
    const maxRight = rawRows.reduce((m, r) => Math.max(m, r.x + r.width), Math.round(s.x + s.w));
    const maxBottom = rawRows.reduce((m, r) => Math.max(m, r.y + r.height), Math.round(s.y + s.h));
    return {
        visible: true,
        x,
        y,
        width: Math.max(1, maxRight - x),
        height: Math.max(1, maxBottom - y),
        rows: rawRows.map(r => ({...r, x: r.x - x, y: r.y - y})),
    };
}
