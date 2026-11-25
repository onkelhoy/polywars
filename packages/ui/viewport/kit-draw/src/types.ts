/** one kit piece: model name (the `url` callback turns it into files), column-major matrix, optional wall paint (`PAINTS` index) + tint */
export type KitPiece = { piece: string; matrix: ArrayLike<number>; paint?: number; tint?: number };

export type KitDrawOptions = {
    /** draw distance in metres per kind (`kind(piece)`), `default` for the rest */
    distance: Record<string, number>;
    /** nearest distance per kind (far stand-ins only draw past where the real pieces end) */
    from: Record<string, number>;
    /** where lod 1, 2, ... start, as parts of the kind's draw distance */
    lods: number[];
    /** toon bands like the props */
    surface: { bands: number; soft: number };
    /** chunk edge, metres */
    cell: number;
};

/** what the drawer needs from a camera (`@papit/game-engine` `Camera` fits) */
export type View = { viewMatrix: ArrayLike<number>; projectionMatrix: ArrayLike<number>; worldPosition?: { x: number; y: number; z: number } };
