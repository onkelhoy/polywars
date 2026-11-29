// Hunt mode page: the menu opens it with its setup in the URL (?amount=..&predators=..#<world code>).
import { readSetup } from '@polywar/menu';
import { hunt } from '@polywar/hunt';
await hunt(readSetup());
