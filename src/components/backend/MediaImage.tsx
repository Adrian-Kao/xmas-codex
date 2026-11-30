import { useEffect,useState } from 'react';
import { mediaService } from '../../services/media.service';
export function MediaImage({roomId,assetId,alt}:{roomId:string;assetId:string;alt:string}){
 const[url,setUrl]=useState(''),[failed,setFailed]=useState(false);
 useEffect(()=>{let active=true,objectUrl='';mediaService.download(roomId,assetId).then(blob=>{if(active){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);}}).catch(()=>{if(active)setFailed(true);});return()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};},[roomId,assetId]);
 return url?<img className="be-media" src={url} alt={alt}/>:<p className="be-muted" role="status">{failed?'圖片暫時無法讀取':'正在讀取圖片…'}</p>;
}
