// The bare session: the world, the player, planes, doors, animals (no mode on top).
import { session } from '@polywar/session';
await session({ title: 'session', mode: 'explore' });
