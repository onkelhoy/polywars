export type Point3 = [number, number, number];

/** what drives the sky each frame (`@polywar/weather` gives cover / grey / drift) */
export type SkyState = {
    /** unit, towards the sun */
    sun: Point3;
    /** unit, towards the moon (`setTime` sets both) */
    moon: Point3;
    /** 0 new .. .5 full .. 1 new */
    phase: number;
    /** 0..1 sky covered */
    cover: number;
    /** 0..1 grey, heavy clouds */
    grey: number;
    /** m the clouds have blown */
    drift: [number, number];
    /** cloud base height, m */
    base: number;
    /** 0..~1.5 lightning flash now (`@polywar/lightning`'s `flash`) */
    flash: number;
    /** unit, towards it */
    flashAt: Point3;
    /** 0..1 storm: cumulonimbus towers (anvil tops) rise round the horizon, the light goes dark and cold */
    storm?: number;
    /** 0..1 rain falling now: cooler, flatter tones */
    wet?: number;
};

/** the look, linear colours (live) */
export type SkyLook = {
    zenith: Point3;
    horizon: Point3;
    overcastZenith: Point3;
    overcastHorizon: Point3;
    sunColour: Point3;
    /** lit cloud tops */
    cloudLit: Point3;
    /** cloud undersides on a fair day (Ghibli blue-lilac) */
    cloudShade: Point3;
    /** rain cloud undersides */
    cloudDark: Point3;
    /** m across one cloud cell */
    cloudScale: number;
    /** toon bands on the clouds, 0 = smooth */
    bands: number;
    /** cirrus up high, 0..1 */
    cirrus: number;
    /** m to fade the cloud layer into the horizon */
    reach: number;
    nightZenith: Point3;
    nightHorizon: Point3;
};

/** the light fields the sky sets (`@polywar/renderer`'s `Light` fits) */
export type SkyLight = {
    sunDirection?: Point3; sunColor: Point3; sunStrength: number; sky: Point3; ground: Point3; ambient: number;
    fogColor: Point3; fogDensity: number;
    /** height fog (see `@polywar/fog`): mist lies low at dawn and in rain */
    fogFalloff?: number; fogBase?: number;
};
