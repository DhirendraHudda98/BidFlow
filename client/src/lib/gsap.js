import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

// Register ScrollTrigger once at module initialization
gsap.registerPlugin(ScrollTrigger);

export { gsap, ScrollTrigger };
