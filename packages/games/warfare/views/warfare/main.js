// Warfare mode page: the menu opens it with its setup in the URL (?bots=..&vehicles=..[&host=..|&game=..]#<world code>).
import { readSetup } from '@polywar/menu';
import { warfare } from '@polywar/warfare';
await warfare(readSetup());
