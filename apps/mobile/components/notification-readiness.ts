import {createContext,useContext} from "react";
export const NotificationReadiness=createContext(false);
export function useNotificationReadiness(){return useContext(NotificationReadiness);}
