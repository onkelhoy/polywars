// Explore mode page: the menu opens it with its setup in the URL (?animals=..&vehicles=..#<world code>).
import { readSetup } from '@polywar/menu';
import { explore } from '@polywar/explore';
await explore(readSetup());
