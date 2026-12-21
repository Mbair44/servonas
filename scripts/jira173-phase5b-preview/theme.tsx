import {palettes} from "../../apps/mobile/lib/theme";
export function useAppTheme(){return {colors:new URLSearchParams(location.search).get("mode")==="dark"?palettes.dark:palettes.light};}
export function createThemedStyles(create:any){return ()=>create(useAppTheme().colors);}
